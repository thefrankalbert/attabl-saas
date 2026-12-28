-- Retour arriere de 20270101090000_journal_gestes_commande.sql.
--
-- ORDRE : d'abord le retour du code (il ecrit de nouveau la ligne d'annulation),
-- puis ce fichier. Dans l'autre ordre, une annulation ne laisserait aucune ligne.
-- Entre les deux, elle en laisse deux. Les lignes deja ecrites restent.
-- consommer_autorisation revient a l'identique. Rejouable.
BEGIN;
-- Meme ordre et meme delai que la migration. ACCESS EXCLUSIVE : DROP TRIGGER l'exige.
SET LOCAL lock_timeout = '400ms';
LOCK TABLE public.orders, public.order_items IN ACCESS EXCLUSIVE MODE;

DROP TRIGGER IF EXISTS "trg_journal_commande_annulee" ON "public"."orders";
DROP TRIGGER IF EXISTS "trg_journal_articles_modifies" ON "public"."order_items";
DROP TRIGGER IF EXISTS "trg_journal_articles_retires" ON "public"."order_items";
DROP FUNCTION IF EXISTS "private"."journaliser_commande_annulee"();
DROP FUNCTION IF EXISTS "private"."journaliser_articles_commande"();
DROP FUNCTION IF EXISTS "private"."resume_article"("jsonb", "text");
DROP FUNCTION IF EXISTS "private"."article_pour_journal"("jsonb");

CREATE OR REPLACE FUNCTION "private"."consommer_autorisation"("p_id" "uuid", "p_acte" "text", "p_tenant" "uuid", "p_order_id" "uuid", "p_coupon_id" "uuid", "p_montant" bigint) RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_a private.autorisations%ROWTYPE;
BEGIN
  IF p_id IS NULL
     OR public.tenant_permission_level(p_tenant, private.droit_de_l_acte(p_acte)) IS DISTINCT FROM 'limited' THEN
    RETURN NULL;
  END IF;
  UPDATE private.autorisations a
     SET utilisee_le = now(), utilisee_txid = txid_current()
   WHERE a.id = p_id
     AND a.acte = p_acte
     AND a.tenant_id = p_tenant
     AND a.demandeur_id = private.ma_ligne_membre(p_tenant)
     AND a.utilisee_le IS NULL
     AND a.expire_le > now()
     AND a.order_id IS NOT DISTINCT FROM p_order_id
     AND a.coupon_id IS NOT DISTINCT FROM p_coupon_id
     AND (a.montant_max IS NULL OR (p_montant IS NOT NULL AND p_montant <= a.montant_max))
  RETURNING * INTO v_a;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- Le responsable doit TOUJOURS detenir l'acte (retire entre la demande et
  -- l'usage : l'autorisation ne vaut plus).
  IF private.niveau_droit_membre(v_a.approbateur_id, private.droit_de_l_acte(p_acte)) IS DISTINCT FROM 'full' THEN
    RETURN NULL;
  END IF;
  PERFORM private.journaliser(p_tenant, 'manager_override_used',
                              CASE WHEN v_a.order_id IS NULL THEN 'coupon' ELSE 'order' END,
                              coalesce(v_a.order_id, v_a.coupon_id),
                              jsonb_build_object('acte', p_acte, 'autorisation_id', v_a.id,
                                                 'approbateur_id', v_a.approbateur_id,
                                                 'approbateur_nom', private.nom_membre(v_a.approbateur_id),
                                                 'demandeur_id', v_a.demandeur_id,
                                                 'demandeur_nom', private.nom_membre(v_a.demandeur_id),
                                                 'montant', p_montant));
  RETURN v_a.approbateur_id;
END;
$$;

COMMIT;

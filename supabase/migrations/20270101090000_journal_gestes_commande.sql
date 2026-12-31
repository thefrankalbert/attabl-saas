-- Journal d'audit : trois gestes sur une commande, ecrits par la base elle-meme,
-- dans la meme transaction que le geste. Geste annule = ligne annulee.
--
--   1. Articles (retrait, prix, quantite, plat, options) : une ligne par commande
--      et par instruction. old_data et new_data portent un resume lisible (prix en
--      unites de la devise), metadata.avant et metadata.apres le detail brut. Le
--      suivi de cuisine et les notes du client ne comptent pas et ne sont pas
--      recopies.
--   2. Annulation : une ligne, a la forme que l'ecran du journal lit deja.
--      Il ne montre que ce qui differe entre old_data et new_data : le numero de
--      commande est donc dans new_data seulement.
--   3. Annulation avec le code d'un responsable : la ligne existante porte en plus
--      le numero de commande.
--
-- Auteur : auth.uid(). Lignes ecrites pour une session de membre seulement ; les
-- taches du service (remise a zero, effacement, conservation) gardent leur trace.
--
-- Une ligne par geste, sans jamais ecarter une ligne ecrite par ailleurs :
--   - commande supprimee : ses articles partent en cascade quand elle n'est deja
--     plus la, seule la ligne de 20261231090000 reste ;
--   - annulation avec un code : la ligne du code suffit. Elle est reconnue par
--     l'autorisation consommee pour cette commande dans la transaction meme.
--
-- ORDRE : sauvegarde, puis cette migration, puis le code qui n'ecrit plus la ligne
-- d'annulation. Entre les deux, une annulation donne deux lignes ; dans l'autre
-- ordre, elle n'en donnerait aucune. Aucun droit ni politique ne change.
-- Rejouable. Retour arriere : le code d'abord, puis
-- supabase/retour-arriere/20270101090000_journal_gestes_commande.sql.
BEGIN;
-- Les deux verrous d'un coup, la commande avant ses articles, comme
-- create_order_with_items. Les lectures continuent. 400 ms et non 5 s : face a un
-- geste qui les prend dans l'autre ordre, la migration renonce avant que PostgreSQL
-- ne cherche un interblocage (1 s) et n'annule ce geste. En cas d'echec ici, rien
-- n'a change : relancer.
SET LOCAL lock_timeout = '400ms';
LOCK TABLE public.orders, public.order_items IN SHARE ROW EXCLUSIVE MODE;

-- ------------------------------------------------------------------ Articles
-- Ce que le journal garde d'un article. Liste fermee : une colonne ajoutee plus
-- tard n'y entre pas toute seule.
CREATE OR REPLACE FUNCTION "private"."article_pour_journal"("p_ligne" "jsonb") RETURNS "jsonb"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  SELECT jsonb_build_object(
    'id', p_ligne -> 'id',
    'menu_item_id', p_ligne -> 'menu_item_id',
    'variant_id', p_ligne -> 'variant_id',
    'item_name', p_ligne -> 'item_name',
    'item_name_en', p_ligne -> 'item_name_en',
    'quantity', p_ligne -> 'quantity',
    'price_at_order', p_ligne -> 'price_at_order',
    'modifiers', p_ligne -> 'modifiers',
    'selected_option', p_ligne -> 'selected_option',
    'selected_variant', p_ligne -> 'selected_variant');
$$;
REVOKE ALL ON FUNCTION "private"."article_pour_journal"("jsonb") FROM PUBLIC, "anon", "authenticated";

-- "2 x Plat (1000 XAF)". Prix stocke en unites mineures : deux decimales pour EUR et
-- USD, aucune pour XAF et XOF, comme create_order_with_items. NULL sans article.
CREATE OR REPLACE FUNCTION "private"."resume_article"("p_article" "jsonb", "p_devise" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  SELECT format('%s x %s (%s)', p_article ->> 'quantity', p_article ->> 'item_name',
                concat_ws(' ', CASE WHEN p_devise IN ('EUR', 'USD')
                                    THEN round((p_article ->> 'price_at_order')::numeric / 100, 2)::text
                                    ELSE p_article ->> 'price_at_order' END, p_devise))
   WHERE jsonb_typeof(p_article) = 'object';
$$;
REVOKE ALL ON FUNCTION "private"."resume_article"("jsonb", "text") FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION "private"."journaliser_articles_commande"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_ecarts jsonb;
BEGIN
  -- Le jeton est lu sans auth.uid(), qui leve une erreur sur un jeton de service
  -- sans identifiant valide.
  IF coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
     <> 'authenticated' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT jsonb_agg(jsonb_build_object('commande', a.order_id,
                                        'avant', private.article_pour_journal(to_jsonb(a))))
      INTO v_ecarts
      FROM lignes_avant a;
  ELSE
    SELECT jsonb_agg(jsonb_build_object('commande', x.commande, 'avant', x.avant, 'apres', x.apres))
      INTO v_ecarts
      FROM (
        SELECT a.order_id AS commande,
               private.article_pour_journal(to_jsonb(a)) AS avant,
               CASE WHEN p.order_id = a.order_id
                    THEN private.article_pour_journal(to_jsonb(p)) END AS apres
          FROM lignes_avant a
          LEFT JOIN lignes_apres p ON p.id = a.id
        UNION ALL
        -- Article arrive d'une autre commande.
        SELECT p.order_id, NULL::jsonb, private.article_pour_journal(to_jsonb(p))
          FROM lignes_apres p
          LEFT JOIN lignes_avant a ON a.id = p.id
         WHERE a.order_id IS DISTINCT FROM p.order_id
      ) x
     WHERE x.avant IS DISTINCT FROM x.apres;
  END IF;
  IF v_ecarts IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM private.journaliser(
            e.tenant_id, 'update', 'order', e.id,
            jsonb_build_object('source', 'base', 'payment_status', e.payment_status,
                               'avant', e.avant, 'apres', e.apres),
            jsonb_build_object('articles', e.resume_avant),
            jsonb_build_object('order_number', e.order_number, 'articles', e.resume_apres))
     FROM (
       SELECT o.id, o.tenant_id, o.order_number, o.payment_status,
              coalesce(jsonb_agg(j.v -> 'avant' ORDER BY j.v -> 'avant' ->> 'id')
                       FILTER (WHERE jsonb_typeof(j.v -> 'avant') = 'object'), '[]'::jsonb) AS avant,
              coalesce(jsonb_agg(j.v -> 'apres' ORDER BY j.v -> 'apres' ->> 'id')
                       FILTER (WHERE jsonb_typeof(j.v -> 'apres') = 'object'), '[]'::jsonb) AS apres,
              string_agg(private.resume_article(j.v -> 'avant', coalesce(o.display_currency, t.currency)),
                         ', ' ORDER BY j.v -> 'avant' ->> 'id') AS resume_avant,
              string_agg(private.resume_article(j.v -> 'apres', coalesce(o.display_currency, t.currency)),
                         ', ' ORDER BY j.v -> 'apres' ->> 'id') AS resume_apres
         FROM jsonb_array_elements(v_ecarts) AS j(v)
         -- Commande supprimee : elle n'est deja plus la, sa propre ligne suffit.
         JOIN public.orders o ON o.id = (j.v ->> 'commande')::uuid
         -- Un restaurant en cours d'effacement n'est deja plus la.
         JOIN public.tenants t ON t.id = o.tenant_id
        GROUP BY o.id
     ) e;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION "private"."journaliser_articles_commande"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE TRIGGER "trg_journal_articles_retires"
  AFTER DELETE ON "public"."order_items"
  REFERENCING OLD TABLE AS "lignes_avant"
  FOR EACH STATEMENT EXECUTE FUNCTION "private"."journaliser_articles_commande"();
CREATE OR REPLACE TRIGGER "trg_journal_articles_modifies"
  AFTER UPDATE ON "public"."order_items"
  REFERENCING OLD TABLE AS "lignes_avant" NEW TABLE AS "lignes_apres"
  FOR EACH STATEMENT EXECUTE FUNCTION "private"."journaliser_articles_commande"();

-- ---------------------------------------------------------------- Annulation
CREATE OR REPLACE FUNCTION "private"."journaliser_commande_annulee"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  IF coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
     <> 'authenticated' THEN
    RETURN NULL;
  END IF;
  -- Annulee avec le code d'un responsable dans cette transaction : ligne deja ecrite.
  IF private.autorisation_de_la_transaction('cancel', NEW.id) THEN
    RETURN NULL;
  END IF;
  PERFORM private.journaliser(
    NEW.tenant_id, 'update', 'order', NEW.id,
    jsonb_build_object('source', 'base', 'payment_status', NEW.payment_status, 'total', NEW.total),
    jsonb_build_object('status', OLD.status),
    jsonb_build_object('status', NEW.status, 'order_number', NEW.order_number));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION "private"."journaliser_commande_annulee"() FROM PUBLIC, "anon", "authenticated";

-- Niveau ligne, avec WHEN : les autres mises a jour d'une commande (encaissement,
-- cuisine) ne paient rien. Au niveau instruction, chacune copierait ses lignes.
CREATE OR REPLACE TRIGGER "trg_journal_commande_annulee"
  AFTER UPDATE ON "public"."orders"
  FOR EACH ROW WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled')
  EXECUTE FUNCTION "private"."journaliser_commande_annulee"();

-- ----------------------------------------------------- Code d'un responsable
-- Corps stocke, plus 'order_number'.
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
                                                 'montant', p_montant,
                                                 'order_number', (SELECT o.order_number FROM public.orders o
                                                                   WHERE o.id = v_a.order_id AND o.tenant_id = p_tenant)));
  RETURN v_a.approbateur_id;
END;
$$;

COMMIT;

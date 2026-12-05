-- Refonte des roles, LOT 3, etape L3-A (ADDITIVE). Conception :
-- audit-attabl-2026-12/conception-lot3.md, ecarts : docs/roles-personnel/ecarts-lot3.md.
--
-- CE QUE CETTE MIGRATION AJOUTE, sans retirer aucun acces :
--   1. Le code du responsable (6 chiffres, hache bcrypt, jamais en clair) et
--      l'autorisation A USAGE UNIQUE liee a UN acte et UNE commande, valable
--      2 minutes, consommee dans la meme transaction que le geste.
--   2. Les gestes "bornes" (niveau `limited`) : annuler, offrir (remise de
--      100 %), rembourser, appliquer un coupon a la caisse, avec le code d'un
--      responsable qui detient l'acte en entier.
--   3. Le serveur (`orders.pay` borne) encaisse les moyens mobile money
--      DECLARES seulement (Wave, Orange Money, MTN, Free) : `record_tender`,
--      l'unique chemin d'encaissement, porte la regle.
--   4. Les sessions de caisse et le comptage A L'AVEUGLE : le caissier ne lit
--      jamais l'attendu ni l'ecart, une seule declaration.
--   5. Elargissements par acte (personne ne perd rien) : supprimer une commande
--      impayee = `orders.cancel` entier ; rembourser = `orders.refund` entier ;
--      offrir = `orders.discount` entier ; annuler = `orders.cancel` entier,
--      EN PLUS de l'ancien droit `orders.pay` (retire par L3-B).
--
-- CE QUI RETIRE UN ACCES N'EST PAS ICI : supabase/migrations-differees/
-- A_DATER_roles_lot3_b_fin_interim.sql (annuler n'est plus ouvert par
-- `orders.pay` seul). A appliquer APRES le code servi.
--
-- SECURITE. Toutes les fonctions nouvelles : search_path vide, EXECUTE retire a
-- PUBLIC et anon. Le restaurant n'est jamais cru : l'appelant doit en etre
-- membre vivant, et ses droits sont lus par `tenant_permission_level` (double
-- authentification comprise). Le responsable n'est pas connecte sur l'appareil :
-- son niveau est lu par `private.niveau_droit_membre` (meme resolution, sans la
-- double authentification, le code tient lieu de preuve).
--
-- JOURNAL. Les fonctions SECURITY DEFINER ecrivent `audit_log` avec l'auteur
-- de la SESSION (auth.uid()) : le declencheur d'auteur ne joue pas en DEFINER.
--
-- Retour arriere (tant que le code du lot 3 n'est pas servi) :
--   supabase/retour-arriere/20261204190000_roles_lot3_a_code_responsable_additif.sql

BEGIN;

-- ===========================================================================
-- 0. Outils communs
-- ===========================================================================

-- Ligne de membre VIVANTE de l'appelant dans ce restaurant (NULL sinon).
CREATE OR REPLACE FUNCTION private.ma_ligne_membre(p_tenant uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT au.id
    FROM public.admin_users au
   WHERE au.user_id = (SELECT auth.uid())
     AND au.tenant_id = p_tenant
     AND au.is_active IS TRUE
     AND au.deleted_at IS NULL
   ORDER BY au.created_at
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION private.ma_ligne_membre(uuid) FROM PUBLIC, anon;
-- Lue par les RPC INVOKER du geste (offrir) : ne rend que la ligne de l'APPELANT.
GRANT EXECUTE ON FUNCTION private.ma_ligne_membre(uuid) TO authenticated;

-- Journal d'audit ecrit depuis une fonction DEFINER : l'auteur est celui de la
-- session, jamais un parametre.
CREATE OR REPLACE FUNCTION private.journaliser(
  p_tenant uuid, p_action text, p_entity_type text, p_entity_id uuid,
  p_metadata jsonb, p_old jsonb DEFAULT NULL, p_new jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_email text;
  v_postes text;
BEGIN
  SELECT au.email, array_to_string(au.postes, '+') INTO v_email, v_postes
    FROM public.admin_users au
   WHERE au.user_id = (SELECT auth.uid()) AND au.tenant_id = p_tenant
     AND au.deleted_at IS NULL
   ORDER BY au.created_at
   LIMIT 1;
  INSERT INTO public.audit_log (tenant_id, user_id, user_email, user_role, action,
                                entity_type, entity_id, old_data, new_data, metadata)
  VALUES (p_tenant, (SELECT auth.uid()),
          coalesce(nullif((SELECT auth.jwt()) ->> 'email', ''), v_email), v_postes,
          p_action, p_entity_type, p_entity_id, p_old, p_new, p_metadata);
END;
$function$;
REVOKE ALL ON FUNCTION private.journaliser(uuid, text, text, uuid, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;

-- Les actions du lot 3 ("Valide par", caisse) ne s'ecrivent QUE depuis les
-- fonctions SECURITY DEFINER de cette migration, qui ecrivent en tant que
-- proprietaire (current_user = postgres). Sans cette garde, tout membre pouvait
-- inserer par l'API une ligne `manager_override_used`, `cash_session_closed`,
-- etc. avec des metadonnees libres, et falsifier le journal que lit le gerant.
-- SECURITY INVOKER : en DEFINER, current_user vaudrait toujours le proprietaire
-- et la garde ne se declencherait jamais. Independante de la politique
-- d'insertion et du declencheur d'auteur : elle reste juste que l'insertion
-- directe dans `audit_log` soit encore ouverte ou deja retiree.
-- Les metadonnees du responsable (`approbateur_nom`, `approbateur_id`) sont
-- reservees elles aussi, quelle que soit l'action : sans cela, une ligne
-- `update` ou `order_cancelled` qui les porte suffisait a fabriquer un
-- "Valide par".
CREATE OR REPLACE FUNCTION public.refuser_journal_lot3_hors_fonction()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND coalesce(NEW.metadata ?| ARRAY['approbateur_nom', 'approbateur_id'], false) THEN
    RAISE EXCEPTION 'Cette ligne du journal ne s''ecrit que par la base'
      USING ERRCODE = '42501', HINT = 'journal_action_reservee';
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND NEW.action IN ('manager_override_granted', 'manager_override_used',
                        'manager_code_failed', 'manager_code_locked',
                        'manager_code_set', 'manager_code_cleared',
                        'cash_session_opened', 'cash_counted',
                        'cash_recount_requested', 'cash_session_closed',
                        'cash_float_changed') THEN
    RAISE EXCEPTION 'Cette ligne du journal ne s''ecrit que par la base'
      USING ERRCODE = '42501', HINT = 'journal_action_reservee';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.refuser_journal_lot3_hors_fonction()
  FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_audit_log_actions_lot3_reservees ON public.audit_log;
CREATE TRIGGER trg_audit_log_actions_lot3_reservees
  BEFORE INSERT OR UPDATE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.refuser_journal_lot3_hors_fonction();

-- Nom affichable d'un membre, recopie au moment du geste (B.6).
CREATE OR REPLACE FUNCTION private.nom_membre(p_admin_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce(nullif(btrim(au.full_name), ''), au.email)
    FROM public.admin_users au WHERE au.id = p_admin_user_id;
$function$;
REVOKE ALL ON FUNCTION private.nom_membre(uuid) FROM PUBLIC, anon, authenticated;

-- Comparaison en temps constant de deux empreintes de meme longueur : la
-- boucle parcourt toujours tous les octets, sans sortie anticipee.
CREATE OR REPLACE FUNCTION private.egal_temps_constant(a bytea, b bytea)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $function$
DECLARE
  v_diff integer := 0;
  i integer;
BEGIN
  IF a IS NULL OR b IS NULL OR length(a) <> length(b) THEN
    RETURN false;
  END IF;
  FOR i IN 0 .. length(a) - 1 LOOP
    v_diff := v_diff | (get_byte(a, i) # get_byte(b, i));
  END LOOP;
  RETURN v_diff = 0;
END;
$function$;
REVOKE ALL ON FUNCTION private.egal_temps_constant(bytea, bytea) FROM PUBLIC, anon, authenticated;

-- Droit du catalogue pour un acte validable (jamais de code construit par
-- concatenation : le balayage du catalogue les verifie tous).
CREATE OR REPLACE FUNCTION private.droit_de_l_acte(p_acte text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $function$
  SELECT CASE p_acte
           WHEN 'cancel' THEN 'orders.cancel'
           WHEN 'discount' THEN 'orders.discount'
           WHEN 'refund' THEN 'orders.refund'
         END;
$function$;
REVOKE ALL ON FUNCTION private.droit_de_l_acte(text) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 1. Niveau d'un droit pour une ligne de membre donnee (B.1)
-- ===========================================================================
-- Corps recopie de public.tenant_permission_level (20261128100300), en
-- remplacant "l'appelant" par la ligne `p_admin_user_id`, et sans la double
-- authentification (le responsable n'a pas de session ici). Parite verifiee par
-- roles_lot3_code_responsable.test.sql.
CREATE OR REPLACE FUNCTION private.niveau_droit_membre(p_admin_user_id uuid, p_perm text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_niveau text;
BEGIN
  IF p_perm IS NULL OR NOT (p_perm = ANY (private.codes_droits())) THEN RETURN NULL; END IF;
  SELECT n.niveau INTO v_niveau
  FROM public.admin_users AS au
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN 'owner' = ANY (au.postes) THEN 'full'
      WHEN au.permission_overrides ? p_perm THEN
        CASE WHEN (au.permission_overrides -> p_perm) = 'true'::jsonb THEN 'full' END
      ELSE (
        SELECT CASE max(CASE x.niveau WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END)
                 WHEN 2 THEN 'full' WHEN 1 THEN 'limited' END
        FROM (
          SELECT CASE
                   WHEN pp.permissions ? p_perm THEN
                     CASE WHEN (pp.permissions -> p_perm) = 'true'::jsonb THEN 'full' END
                   ELSE m.niveau
                 END AS niveau
          FROM unnest(au.postes) AS p(poste)
          LEFT JOIN public.poste_permissions AS pp
                 ON pp.tenant_id = au.tenant_id AND pp.poste = p.poste
          LEFT JOIN private.matrice_postes() AS m
                 ON m.poste = p.poste AND m.droit = p_perm
        ) AS x
      )
    END AS niveau
  ) AS n
  WHERE au.id = p_admin_user_id
    AND au.is_active IS TRUE
    AND au.deleted_at IS NULL
    AND n.niveau IS NOT NULL;
  RETURN v_niveau;
END;
$function$;
REVOKE ALL ON FUNCTION private.niveau_droit_membre(uuid, text) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2. Code du responsable (B.2, F.1, F.2)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS private.codes_responsables (
  admin_user_id  uuid PRIMARY KEY REFERENCES public.admin_users(id) ON DELETE CASCADE,
  tenant_id      uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code_hash      text NOT NULL,
  echecs         integer NOT NULL DEFAULT 0 CHECK (echecs >= 0),
  bloque_jusqu   timestamptz,
  modifie_le     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS codes_responsables_tenant_id_idx ON private.codes_responsables (tenant_id);
ALTER TABLE private.codes_responsables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.codes_responsables FROM PUBLIC, anon, authenticated, service_role;

-- Blocage PAR EMPLOYE demandeur : 5 erreurs en 15 minutes, tous responsables
-- confondus, bloquent CET employe 15 minutes. Il ne peut donc pas bloquer le
-- code de son gerant en se trompant expres (le gerant a son propre compteur).
CREATE TABLE IF NOT EXISTS private.essais_code_employes (
  demandeur_id   uuid PRIMARY KEY REFERENCES public.admin_users(id) ON DELETE CASCADE,
  echecs         integer NOT NULL DEFAULT 0 CHECK (echecs >= 0),
  premier_echec  timestamptz,
  bloque_jusqu   timestamptz
);
ALTER TABLE private.essais_code_employes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.essais_code_employes FROM PUBLIC, anon, authenticated, service_role;

-- Un code faible est refuse a l'ecriture : 6 chiffres identiques, suite
-- croissante ou decroissante.
CREATE OR REPLACE FUNCTION private.code_valide(p_code text)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $function$
  SELECT p_code ~ '^[0-9]{6}$'
     AND p_code !~ '^(.)\1{5}$'
     AND strpos('0123456789012345', p_code) = 0
     AND strpos('9876543210987654', p_code) = 0;
$function$;
REVOKE ALL ON FUNCTION private.code_valide(text) FROM PUBLIC, anon, authenticated;

-- L'appelant definit SON code pour CE restaurant. Seulement s'il detient au
-- moins un acte a valider (annuler, remise, rembourser) en entier.
CREATE OR REPLACE FUNCTION public.definir_mon_code(p_tenant uuid, p_code text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_moi uuid := private.ma_ligne_membre(p_tenant);
BEGIN
  IF v_moi IS NULL
     OR NOT (public.has_tenant_write_permission(p_tenant, 'orders.cancel')
             OR public.has_tenant_write_permission(p_tenant, 'orders.discount')
             OR public.has_tenant_write_permission(p_tenant, 'orders.refund')) THEN
    RAISE EXCEPTION 'Seul un responsable qui valide des gestes a un code'
      USING ERRCODE = '42501', HINT = 'code_reserve_responsable';
  END IF;
  IF p_code IS NULL OR NOT private.code_valide(p_code) THEN
    RAISE EXCEPTION 'Code trop simple : 6 chiffres, pas de suite ni de chiffre repete'
      USING ERRCODE = '22023', HINT = 'code_faible';
  END IF;
  INSERT INTO private.codes_responsables (admin_user_id, tenant_id, code_hash, echecs, bloque_jusqu, modifie_le)
  VALUES (v_moi, p_tenant, extensions.crypt(p_code, extensions.gen_salt('bf', 10)), 0, NULL, now())
  ON CONFLICT (admin_user_id) DO UPDATE
    SET code_hash = EXCLUDED.code_hash, echecs = 0, bloque_jusqu = NULL, modifie_le = now();
  PERFORM private.journaliser(p_tenant, 'manager_code_set', 'admin_user', v_moi,
                              jsonb_build_object('nom', private.nom_membre(v_moi)));
END;
$function$;
REVOKE ALL ON FUNCTION public.definir_mon_code(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_mon_code(uuid, text) TO authenticated;

-- L'appelant a-t-il un code dans ce restaurant ? (ecran du profil)
CREATE OR REPLACE FUNCTION public.mon_code_defini(p_tenant uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT EXISTS (SELECT 1 FROM private.codes_responsables c
                  WHERE c.admin_user_id = private.ma_ligne_membre(p_tenant)
                    AND c.tenant_id = p_tenant);
$function$;
REVOKE ALL ON FUNCTION public.mon_code_defini(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_code_defini(uuid) TO authenticated;

-- Le proprietaire efface le code d'un membre (oubli, depart).
CREATE OR REPLACE FUNCTION public.effacer_code_membre(p_tenant uuid, p_admin_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NOT public.is_tenant_owner(p_tenant) THEN
    RAISE EXCEPTION 'Seul le proprietaire efface le code d''un membre' USING ERRCODE = '42501';
  END IF;
  DELETE FROM private.codes_responsables c
   WHERE c.admin_user_id = p_admin_user_id AND c.tenant_id = p_tenant;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM private.journaliser(p_tenant, 'manager_code_cleared', 'admin_user', p_admin_user_id,
                              jsonb_build_object('nom', private.nom_membre(p_admin_user_id)));
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.effacer_code_membre(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.effacer_code_membre(uuid, uuid) TO authenticated;

-- Responsables qui peuvent valider CET acte pour l'appelant : membres vivants,
-- autres que lui, qui detiennent l'acte en entier ET ont un code. Rend le nom
-- et l'identifiant, rien d'autre.
CREATE OR REPLACE FUNCTION public.responsables_pour(p_tenant uuid, p_acte text)
RETURNS TABLE (id uuid, nom text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_moi uuid := private.ma_ligne_membre(p_tenant);
BEGIN
  IF p_acte NOT IN ('cancel', 'discount', 'refund') THEN
    RAISE EXCEPTION 'Acte inconnu' USING ERRCODE = '22023';
  END IF;
  IF v_moi IS NULL OR public.tenant_permission_level(p_tenant, private.droit_de_l_acte(p_acte)) IS NULL THEN
    RAISE EXCEPTION 'Acte non autorise' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT au.id, private.nom_membre(au.id)
    FROM public.admin_users au
    JOIN private.codes_responsables c ON c.admin_user_id = au.id AND c.tenant_id = p_tenant
   WHERE au.tenant_id = p_tenant
     AND au.id <> v_moi
     AND au.is_active IS TRUE
     AND au.deleted_at IS NULL
     AND private.niveau_droit_membre(au.id, private.droit_de_l_acte(p_acte)) = 'full'
   ORDER BY 2;
END;
$function$;
REVOKE ALL ON FUNCTION public.responsables_pour(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.responsables_pour(uuid, text) TO authenticated;

-- ===========================================================================
-- 3. Autorisation a usage unique (B.3, F.3)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS private.autorisations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  demandeur_id    uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  approbateur_id  uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  acte            text NOT NULL CHECK (acte IN ('cancel', 'discount', 'refund')),
  order_id        uuid,
  coupon_id       uuid,
  montant_max     bigint CHECK (montant_max IS NULL OR montant_max > 0),
  cree_le         timestamptz NOT NULL DEFAULT now(),
  expire_le       timestamptz NOT NULL,
  utilisee_le     timestamptz,
  utilisee_txid   bigint,
  -- Une remise est liee a UNE commande (offrir) ou a UN coupon (caisse) ;
  -- annuler et rembourser toujours a une commande.
  CHECK ((acte = 'discount' AND (order_id IS NULL) <> (coupon_id IS NULL))
         OR (acte <> 'discount' AND order_id IS NOT NULL AND coupon_id IS NULL))
);
CREATE INDEX IF NOT EXISTS autorisations_tenant_id_idx ON private.autorisations (tenant_id);
CREATE INDEX IF NOT EXISTS autorisations_demandeur_id_idx ON private.autorisations (demandeur_id);
CREATE INDEX IF NOT EXISTS autorisations_approbateur_id_idx ON private.autorisations (approbateur_id);
CREATE INDEX IF NOT EXISTS autorisations_txid_idx ON private.autorisations (utilisee_txid)
  WHERE utilisee_txid IS NOT NULL;
ALTER TABLE private.autorisations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.autorisations FROM PUBLIC, anon, authenticated, service_role;

-- L'employe demande, depuis SA session, une autorisation pour UN acte. Le code
-- faux ne LEVE PAS d'erreur : il rend un refus, pour que le compteur d'echecs
-- et le journal soient bien ecrits (une erreur annulerait la transaction).
-- Reponse : {"ok": true, "autorisation_id": ...} ou {"ok": false, "raison": ...}
-- raison : code_faux | employe_bloque | code_bloque | code_absent.
CREATE OR REPLACE FUNCTION public.demander_autorisation(
  p_tenant uuid, p_acte text, p_approbateur uuid, p_code text,
  p_order_id uuid DEFAULT NULL, p_coupon_id uuid DEFAULT NULL, p_montant bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_droit text;
  v_moi uuid := private.ma_ligne_membre(p_tenant);
  v_niveau text;
  v_essai private.essais_code_employes%ROWTYPE;
  v_code private.codes_responsables%ROWTYPE;
  v_bon boolean;
  v_id uuid;
  v_meta jsonb;
  v_entite text := CASE WHEN p_order_id IS NULL THEN 'coupon' ELSE 'order' END;
BEGIN
  IF p_acte IS NULL OR p_acte NOT IN ('cancel', 'discount', 'refund') THEN
    RAISE EXCEPTION 'Acte inconnu' USING ERRCODE = '22023';
  END IF;
  v_droit := private.droit_de_l_acte(p_acte);

  -- (1) L'appelant : membre vivant, niveau EXACTEMENT borne pour l'acte. Un
  -- code ne donne jamais un droit "Non" (le serveur ne rembourse pas).
  IF v_moi IS NULL THEN
    RAISE EXCEPTION 'Acte non autorise' USING ERRCODE = '42501', HINT = 'acte_non_autorise';
  END IF;
  v_niveau := public.tenant_permission_level(p_tenant, v_droit);
  IF v_niveau = 'full' THEN
    RAISE EXCEPTION 'Vous pouvez faire ce geste sans code' USING ERRCODE = '22023', HINT = 'code_inutile';
  END IF;
  IF v_niveau IS DISTINCT FROM 'limited' THEN
    RAISE EXCEPTION 'Acte non autorise' USING ERRCODE = '42501', HINT = 'acte_non_autorise';
  END IF;

  -- (2) L'objet du geste appartient a ce restaurant.
  IF p_acte = 'discount' THEN
    IF (p_order_id IS NULL) = (p_coupon_id IS NULL) THEN
      RAISE EXCEPTION 'Une remise vise une commande ou un coupon' USING ERRCODE = '22023';
    END IF;
  ELSIF p_order_id IS NULL OR p_coupon_id IS NOT NULL THEN
    RAISE EXCEPTION 'Commande requise' USING ERRCODE = '22023';
  END IF;
  IF p_order_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.orders o WHERE o.id = p_order_id AND o.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_coupon_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.coupons c WHERE c.id = p_coupon_id AND c.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Coupon introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_acte = 'refund' AND (p_montant IS NULL OR p_montant <= 0) THEN
    RAISE EXCEPTION 'Montant du remboursement requis' USING ERRCODE = '22023';
  END IF;

  -- (3) Le responsable : membre vivant du meme restaurant, autre que
  -- l'appelant, qui detient l'acte en entier MAINTENANT.
  IF p_approbateur IS NULL OR p_approbateur = v_moi OR NOT EXISTS (
       SELECT 1 FROM public.admin_users a
        WHERE a.id = p_approbateur AND a.tenant_id = p_tenant
          AND a.is_active IS TRUE AND a.deleted_at IS NULL)
     OR private.niveau_droit_membre(p_approbateur, v_droit) IS DISTINCT FROM 'full' THEN
    RAISE EXCEPTION 'Ce responsable ne peut pas valider ce geste'
      USING ERRCODE = '42501', HINT = 'responsable_invalide';
  END IF;

  v_meta := jsonb_build_object('acte', p_acte, 'approbateur_id', p_approbateur,
                               'approbateur_nom', private.nom_membre(p_approbateur),
                               'demandeur_id', v_moi, 'demandeur_nom', private.nom_membre(v_moi),
                               'order_id', p_order_id, 'coupon_id', p_coupon_id,
                               'montant', p_montant);

  -- (4) Blocage de l'employe (verrou de sa ligne : deux essais concurrents
  -- comptent tous les deux).
  INSERT INTO private.essais_code_employes (demandeur_id) VALUES (v_moi)
  ON CONFLICT (demandeur_id) DO NOTHING;
  SELECT * INTO v_essai FROM private.essais_code_employes e
   WHERE e.demandeur_id = v_moi FOR UPDATE;
  IF v_essai.bloque_jusqu IS NOT NULL AND v_essai.bloque_jusqu > now() THEN
    RETURN jsonb_build_object('ok', false, 'raison', 'employe_bloque',
                              'jusqu', v_essai.bloque_jusqu);
  END IF;

  -- (5) Code du responsable, bloque ou absent.
  SELECT * INTO v_code FROM private.codes_responsables c
   WHERE c.admin_user_id = p_approbateur AND c.tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'raison', 'code_absent');
  END IF;
  IF v_code.bloque_jusqu IS NOT NULL AND v_code.bloque_jusqu > now() THEN
    RETURN jsonb_build_object('ok', false, 'raison', 'code_bloque', 'jusqu', v_code.bloque_jusqu);
  END IF;

  -- (6) Verification : bcrypt, puis comparaison en temps constant des
  -- empreintes SHA-256 (meme longueur, aucun arret au premier octet different).
  v_bon := p_code IS NOT NULL AND p_code ~ '^[0-9]{6}$'
           AND private.egal_temps_constant(
                 extensions.digest(extensions.crypt(p_code, v_code.code_hash), 'sha256'),
                 extensions.digest(v_code.code_hash, 'sha256'));

  IF NOT v_bon THEN
    -- Compteur de l'employe : fenetre de 15 minutes, 5 erreurs = 15 minutes.
    UPDATE private.essais_code_employes e
       SET echecs = CASE WHEN e.premier_echec IS NULL OR e.premier_echec < now() - interval '15 minutes'
                         THEN 1 ELSE e.echecs + 1 END,
           premier_echec = CASE WHEN e.premier_echec IS NULL OR e.premier_echec < now() - interval '15 minutes'
                                THEN now() ELSE e.premier_echec END
     WHERE e.demandeur_id = v_moi
     RETURNING * INTO v_essai;
    IF v_essai.echecs >= 5 THEN
      UPDATE private.essais_code_employes e
         SET bloque_jusqu = now() + interval '15 minutes', echecs = 0, premier_echec = NULL
       WHERE e.demandeur_id = v_moi;
    END IF;
    -- Compteur du responsable : 10 erreurs cumulees = code bloque 15 minutes.
    UPDATE private.codes_responsables c
       SET echecs = c.echecs + 1
     WHERE c.admin_user_id = p_approbateur
     RETURNING * INTO v_code;
    PERFORM private.journaliser(p_tenant, 'manager_code_failed', v_entite,
                                coalesce(p_order_id, p_coupon_id), v_meta);
    IF v_code.echecs >= 10 THEN
      UPDATE private.codes_responsables c
         SET bloque_jusqu = now() + interval '15 minutes', echecs = 0
       WHERE c.admin_user_id = p_approbateur;
      PERFORM private.journaliser(p_tenant, 'manager_code_locked', 'admin_user', p_approbateur, v_meta);
      -- Alerte (F.2) : une notification personnelle au proprietaire et a
      -- chaque gerant VIVANT du restaurant (centre de notifications de
      -- l'admin, meme table que les autres alertes). Le texte est en francais,
      -- comme les autres notifications ecrites par la base.
      INSERT INTO public.notifications (tenant_id, user_id, type, title, body)
      SELECT p_tenant, a.user_id, 'warning', 'Code de validation bloque',
             'Le code de ' || coalesce(private.nom_membre(p_approbateur), 'un responsable')
             || ' est bloque 15 minutes apres 10 erreurs. Derniere tentative : '
             || coalesce(private.nom_membre(v_moi), 'un employe') || '.'
        FROM public.admin_users a
       WHERE a.tenant_id = p_tenant
         AND a.user_id IS NOT NULL
         AND a.is_active IS TRUE
         AND a.deleted_at IS NULL
         AND a.postes && ARRAY['owner', 'manager']::text[];
    END IF;
    RETURN jsonb_build_object('ok', false, 'raison', 'code_faux');
  END IF;

  -- (7) Succes : compteurs remis a zero, autorisation de 2 minutes.
  UPDATE private.essais_code_employes e SET echecs = 0, premier_echec = NULL
   WHERE e.demandeur_id = v_moi;
  UPDATE private.codes_responsables c SET echecs = 0 WHERE c.admin_user_id = p_approbateur;
  INSERT INTO private.autorisations (tenant_id, demandeur_id, approbateur_id, acte, order_id,
                                     coupon_id, montant_max, expire_le)
  VALUES (p_tenant, v_moi, p_approbateur, p_acte, p_order_id, p_coupon_id,
          CASE WHEN p_acte = 'refund' THEN p_montant END, now() + interval '2 minutes')
  RETURNING id INTO v_id;
  PERFORM private.journaliser(p_tenant, 'manager_override_granted', v_entite,
                              coalesce(p_order_id, p_coupon_id),
                              v_meta || jsonb_build_object('autorisation_id', v_id));
  RETURN jsonb_build_object('ok', true, 'autorisation_id', v_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.demander_autorisation(uuid, text, uuid, text, uuid, uuid, bigint)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demander_autorisation(uuid, text, uuid, text, uuid, uuid, bigint)
  TO authenticated;

-- Consommation, appelee seulement par les fonctions du geste. Rend
-- l'approbateur, ou NULL si l'autorisation n'existe pas, a deja servi, a
-- expire, vise un autre acte, une autre commande, un autre coupon, un autre
-- employe ou un montant plus haut. Le niveau borne de l'appelant est rejuge ici
-- (un droit retire entre-temps ne passe pas).
CREATE OR REPLACE FUNCTION private.consommer_autorisation(
  p_id uuid, p_acte text, p_tenant uuid, p_order_id uuid, p_coupon_id uuid, p_montant bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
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
$function$;
REVOKE ALL ON FUNCTION private.consommer_autorisation(uuid, text, uuid, uuid, uuid, bigint)
  FROM PUBLIC, anon, authenticated, service_role;

-- Enveloppe publique : consomme ou leve 42501. Utilisee par les RPC INVOKER du
-- geste (annuler, offrir) et par la route de caisse (coupon, avec le client DE
-- L'EMPLOYE). Hors d'un geste, elle ne fait que gaspiller une autorisation de
-- l'appelant lui-meme : chaque appel PostgREST est sa propre transaction, la
-- preuve `autorisation_de_la_transaction` ne survit pas.
CREATE OR REPLACE FUNCTION public.utiliser_autorisation(
  p_autorisation uuid, p_acte text, p_tenant uuid,
  p_order_id uuid DEFAULT NULL, p_coupon_id uuid DEFAULT NULL, p_montant bigint DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF private.consommer_autorisation(p_autorisation, p_acte, p_tenant, p_order_id,
                                    p_coupon_id, p_montant) IS NULL THEN
    RAISE EXCEPTION 'Validation du responsable expiree ou invalide : redemandez le code'
      USING ERRCODE = '42501', HINT = 'autorisation_invalide';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.utiliser_autorisation(uuid, text, uuid, uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.utiliser_autorisation(uuid, text, uuid, uuid, uuid, bigint) TO authenticated;

-- Preuve lue par les declencheurs : une autorisation de CET acte, pour CETTE
-- commande, consommee par l'appelant DANS CETTE TRANSACTION.
CREATE OR REPLACE FUNCTION private.autorisation_de_la_transaction(p_acte text, p_order_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM private.autorisations a
     WHERE a.utilisee_txid = txid_current()
       AND a.acte = p_acte
       AND a.order_id = p_order_id
       AND a.demandeur_id = ANY (private.mes_lignes_membre()));
$function$;
REVOKE ALL ON FUNCTION private.autorisation_de_la_transaction(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.autorisation_de_la_transaction(text, uuid) TO authenticated;

-- ===========================================================================
-- 4. Encaissement du serveur : moyens mobile money declares (B.5, F.4)
-- ===========================================================================
-- Liste a UN seul endroit, en miroir de MERCHANT_METHOD_IDS
-- (src/lib/payments/methods.ts ; un test Vitest compare les deux).
CREATE OR REPLACE FUNCTION private.moyens_compte_marchand()
RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = '' AS $function$
  SELECT ARRAY['wave', 'orange_money', 'mtn_momo', 'free_money']::text[];
$function$;
REVOKE ALL ON FUNCTION private.moyens_compte_marchand() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.moyens_compte_marchand() TO authenticated;

-- L'appelant peut-il encaisser CE moyen ? entier : tout ; borne : le compte
-- marchand seulement ; aucun : rien.
CREATE OR REPLACE FUNCTION private.peut_encaisser(p_tenant uuid, p_method text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT CASE public.tenant_permission_level(p_tenant, 'orders.pay')
           WHEN 'full' THEN true
           WHEN 'limited' THEN coalesce(p_method = ANY (private.moyens_compte_marchand()), false)
           ELSE false
         END;
$function$;
REVOKE ALL ON FUNCTION private.peut_encaisser(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.peut_encaisser(uuid, text) TO authenticated;

-- record_tender : corps de 20261204130100, seul le controle du droit change
-- (bloc 2) : `orders.pay` entier, ou borne pour un moyen marchand. Pour le role
-- service (route caisse), l'auteur est obligatoire et doit avoir `orders.pay`,
-- et, avec un niveau borne, ne peut pas encaisser un moyen hors du compte
-- marchand : la route le verifie deja, la base le reverifie.
CREATE OR REPLACE FUNCTION public.record_tender(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount bigint DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_require_pending boolean DEFAULT false,
  p_tip_ajout bigint DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_service boolean := auth.role() = 'service_role';
  v_auteur uuid;
  v_o record;
  v_net bigint;
  v_reste bigint;
  v_montant bigint;
  v_payment_id uuid;
  v_cle_commande uuid;
  v_etat jsonb;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF v_service OR public.is_super_admin() THEN
    IF p_created_by IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.admin_users a
       WHERE a.id = p_created_by AND a.tenant_id = p_tenant_id
         AND a.is_active IS TRUE AND a.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Auteur inconnu pour ce restaurant' USING ERRCODE = '22023';
    END IF;
    -- Cle de service (route de caisse) : l'auteur est OBLIGATOIRE et doit
    -- pouvoir encaisser. La route le nomme toujours ; sans cette regle, un
    -- appel de service sans auteur, ou au nom d'un membre sans `orders.pay`,
    -- inscrivait un paiement que personne n'avait le droit de prendre.
    IF v_service AND (p_created_by IS NULL
                      OR private.niveau_droit_membre(p_created_by, 'orders.pay') IS NULL) THEN
      RAISE EXCEPTION 'Encaissement sans auteur autorise' USING ERRCODE = '42501';
    END IF;
    IF p_created_by IS NOT NULL
       AND private.niveau_droit_membre(p_created_by, 'orders.pay') = 'limited'
       AND NOT coalesce(p_method = ANY (private.moyens_compte_marchand()), false) THEN
      RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
        USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
    END IF;
    v_auteur := p_created_by;
  ELSE
    SELECT a.id INTO v_auteur
      FROM public.admin_users a
     WHERE a.user_id = (SELECT auth.uid())
       AND a.tenant_id = p_tenant_id
       AND a.is_active IS TRUE
       AND a.deleted_at IS NULL
     LIMIT 1;
    IF v_auteur IS NULL THEN
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
    IF NOT private.peut_encaisser(p_tenant_id, p_method) THEN
      IF public.tenant_permission_level(p_tenant_id, 'orders.pay') = 'limited' THEN
        RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
          USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
      END IF;
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_method IS NULL
     OR p_method NOT IN ('cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu' USING ERRCODE = '22023', HINT = 'payments_moyen_inconnu';
  END IF;
  IF p_amount IS NOT NULL AND p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;

  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.display_currency
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id, p.order_id INTO v_payment_id, v_cle_commande
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    IF FOUND THEN
      IF v_cle_commande IS DISTINCT FROM p_order_id THEN
        RAISE EXCEPTION 'Cle d''encaissement deja utilisee pour une autre commande'
          USING ERRCODE = '23505', HINT = 'cle_autre_commande';
      END IF;
      IF NOT v_service THEN
        RETURN jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
      END IF;
      RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
             || jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
    END IF;
  END IF;

  IF v_o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande annulee'
      USING ERRCODE = '22023', HINT = 'commande_annulee';
  END IF;
  IF v_o.payment_status = 'comp' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande offerte'
      USING ERRCODE = '22023', HINT = 'commande_offerte';
  END IF;
  IF (coalesce(p_require_pending, false) OR coalesce(p_tip_ajout, 0) > 0)
     AND v_o.payment_status IS DISTINCT FROM 'pending' THEN
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;

  IF coalesce(p_tip_ajout, 0) > 0 THEN
    IF coalesce(v_o.tip_amount, 0) + p_tip_ajout >
         (CASE WHEN v_o.display_currency IN ('EUR', 'USD') THEN 100000000 ELSE 1000000 END) THEN
      RAISE EXCEPTION 'Pourboire trop eleve' USING ERRCODE = '22023';
    END IF;
    UPDATE public.orders o
       SET tip_amount = coalesce(o.tip_amount, 0) + p_tip_ajout
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
    v_o.tip_amount := coalesce(v_o.tip_amount, 0) + p_tip_ajout;
  END IF;

  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_reste := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0) - v_net;
  v_montant := coalesce(p_amount, v_reste);

  IF p_amount IS NULL AND v_montant = 0 AND v_net = 0 AND v_o.payment_status = 'pending' THEN
    IF NOT (v_service OR public.is_super_admin() OR public.has_tenant_money_permission(p_tenant_id)) THEN
      RAISE EXCEPTION 'Solder une commande a 0 exige l''autorite sur l''argent' USING ERRCODE = '42501';
    END IF;
  ELSIF p_amount IS NULL AND v_montant <= 0 THEN
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;
  IF v_montant > v_reste THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur, p_client_request_id)
  RETURNING id INTO v_payment_id;

  IF NOT v_service THEN
    UPDATE public.orders o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  v_etat := private.recalculer_reglement(p_order_id, p_tenant_id);
  IF NOT v_service THEN
    RETURN jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
  END IF;
  RETURN v_etat || jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
END;
$function$;

-- encaisser_commande : corps de 20261204130100, seul le refus explicite change
-- (`peut_encaisser` au lieu de `orders.pay` entier).
CREATE OR REPLACE FUNCTION public.encaisser_commande(
  p_order_id uuid,
  p_tenant_id uuid,
  p_method text,
  p_tip_ajout bigint DEFAULT 0,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reponse jsonb;
  v_etat record;
BEGIN
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND NOT private.peut_encaisser(p_tenant_id, p_method)
  THEN
    RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
  END IF;

  SELECT o.payment_status, o.status INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF NOT FOUND OR v_etat.payment_status IS DISTINCT FROM 'pending' OR v_etat.status = 'cancelled' THEN
    RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                              'status', v_etat.status);
  END IF;

  v_reponse := public.record_tender(p_order_id, p_tenant_id, NULL, p_method,
                                    p_client_request_id, p_created_by, true,
                                    coalesce(p_tip_ajout, 0));

  SELECT o.payment_status, o.status, o.session_id INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF coalesce((v_reponse ->> 'inserted')::boolean, false) THEN
    RETURN jsonb_build_object('paid', true, 'session_id', v_etat.session_id);
  END IF;
  RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                            'status', v_etat.status);
END;
$$;

-- Fermer une table reglee n'est pas un geste d'argent : le niveau borne
-- d'`orders.pay` suffit (sans cela, l'encaissement mobile money du serveur
-- echouait a la fermeture de la table, appelee dans la meme transaction).
-- Corps de 20261115200000 sinon inchange, search_path vide (noms deja
-- qualifies).
CREATE OR REPLACE FUNCTION public.close_table_session_if_settled(
  p_session_id uuid, p_tenant_id uuid,
  p_stale_before timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_require_served boolean DEFAULT true)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare
  v_table_number text;
  v_stale_before timestamptz;
begin
  -- Membre du restaurant, super admin ou service_role; refus sinon.
  perform public.assert_tenant_member(p_tenant_id);

  if coalesce(auth.role(), '') <> 'service_role' then
    if not p_require_served then
      raise exception 'access denied: manual table release is server-side only'
        using errcode = '42501';
    end if;
    -- Meme droit que la policy UPDATE de table_sessions: un employe connecte
    -- ne ferme une table que s'il peut encaisser (lot 3 : le niveau borne du
    -- serveur, qui encaisse le mobile money, suffit). Les gestes de cuisine et
    -- de salle passent par le serveur applicatif (service_role).
    if public.tenant_permission_level(p_tenant_id, 'orders.pay') is null then
      raise exception 'access denied: closing a table requires orders.pay'
        using errcode = '42501';
    end if;
  end if;

  -- Le delai "commande payee jamais servie" ne se negocie pas: seul le serveur
  -- applicatif (service_role) le fournit. Un employe connecte qui passerait sa
  -- propre limite (ex: now()) liberait une table payee encore en cuisine.
  v_stale_before := case
    when coalesce(auth.role(), '') = 'service_role' then p_stale_before
    -- Meme valeur que STALE_PAID_ORDER_MS (src/services/order/order-lifecycle.ts).
    else now() - interval '2 hours'
  end;

  select table_number into v_table_number
  from public.table_sessions
  where id = p_session_id and tenant_id = p_tenant_id and status = 'open';
  if v_table_number is null then
    return 'not_open';
  end if;

  -- MEME cle que create_order_with_items: les deux s'excluent mutuellement.
  perform pg_advisory_xact_lock(
    hashtext('table_session:' || p_tenant_id::text || ':' || v_table_number)
  );

  if exists (
    select 1
    from public.orders o
    where o.tenant_id = p_tenant_id
      and o.session_id = p_session_id
      and o.status <> 'cancelled'
      and (
        coalesce(o.payment_status, 'pending') in ('pending', 'partial')
        or (
          p_require_served
          and o.status not in ('delivered', 'served')
          and (v_stale_before is null or o.created_at > v_stale_before)
        )
      )
  ) then
    return 'unsettled';
  end if;

  update public.table_sessions
  set status = 'closed', closed_at = now()
  where id = p_session_id and tenant_id = p_tenant_id and status = 'open';

  return case when found then 'closed' else 'not_open' end;
end;
$$;

-- ===========================================================================
-- 5. Les gestes, acte par acte (B.4, F.5)
-- ===========================================================================

-- Garde des colonnes de `orders`. Changements par rapport a 20261124150000 :
--   - annuler : `orders.pay` (interim du lot 1, retire par L3-B) OU
--     `orders.cancel` entier OU une autorisation 'cancel' de la transaction ;
--   - offrir (pending -> comp, colonnes de l'offert SEULEMENT) : autorite argent
--     OU `orders.discount` entier OU une autorisation 'discount' de la
--     transaction pour cette commande. Un offert autorise n'exige pas
--     `orders.pay` (le serveur borne offre avec le code).
CREATE OR REPLACE FUNCTION public.refuser_argent_sans_orders_pay()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  -- B138: la commande est-elle offerte ou remboursee, avant et apres.
  v_argent_avant boolean :=
    coalesce(OLD.payment_status, '') IN ('comp', 'refunded') OR coalesce(OLD.is_comp, false);
  v_argent_apres boolean :=
    coalesce(NEW.payment_status, '') IN ('comp', 'refunded') OR coalesce(NEW.is_comp, false);
  v_hors_cuisine boolean;
  v_annulation boolean;
  v_offert_autorise boolean := false;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- B144: une commande annulee ne revient pas. L'annulation a rendu le stock et
  -- le coupon; la sortir de `cancelled` ne les reprend pas. Aucun client, quel
  -- que soit son droit (l'application ne fait jamais cette transition).
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande annulee ne peut pas revenir: creez une nouvelle commande'
      USING ERRCODE = '42501';
  END IF;

  -- B68: une commande payee ne s'annule pas; elle se rembourse.
  IF OLD.payment_status = 'paid'
     AND NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande payee ne peut pas etre annulee: utilisez un remboursement'
      USING ERRCODE = '42501';
  END IF;

  -- LISTE BLANCHE, comme la section 10 pour `order_items`. Sans `orders.pay`,
  -- seules ces colonnes peuvent changer: faire avancer la commande (`status`,
  -- `served_at`), la prendre en charge (`server_id`), et `updated_at` que le
  -- declencheur update_orders_updated_at reecrit de toute facon. Une premiere
  -- version listait au contraire les colonnes INTERDITES: toute colonne
  -- oubliee restait ouverte au serveur par l'API directe, y compris
  -- `wave_checkout_id` et `orange_money_pay_token`, qui relient un paiement
  -- mobile a SA commande (les reecrire fait payer une commande par l'argent
  -- d'une autre). Une colonne ajoutee plus tard est gardee par defaut.
  -- Les seuls UPDATE applicatifs sous jeton d'employe sans `orders.pay`
  -- (order-lifecycle: status + served_at; assignment.service: server_id)
  -- n'ecrivent que ces colonnes. Seule exception (lot 3) : l'offert autorise
  -- ci-dessous, borne a ses propres colonnes.
  v_hors_cuisine :=
       (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at'])
         IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at']);
  -- Annuler une note impayee apres avoir pris l'argent est le detournement
  -- classique: l'annulation reste une operation d'argent (droit d'annuler,
  -- ou validation d'un responsable, plus bas).
  v_annulation := NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled';

  -- Offrir : une commande non reglee passe a 'comp' et SEULES les colonnes de
  -- l'offert changent (plus celles du suivi de cuisine).
  IF OLD.payment_status = 'pending' AND NOT v_argent_avant
     AND NEW.payment_status = 'comp' AND NOT v_annulation
     AND (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at', 'caisse_at',
                                'payment_status', 'is_comp', 'comp_reason', 'comped_by',
                                'comped_at', 'comp_amount'])
         IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at', 'caisse_at',
                                'payment_status', 'is_comp', 'comp_reason', 'comped_by',
                                'comped_at', 'comp_amount'])
  THEN
    v_offert_autorise :=
         public.has_tenant_money_permission(OLD.tenant_id)
      OR public.has_tenant_write_permission(OLD.tenant_id, 'orders.discount')
      OR private.autorisation_de_la_transaction('discount', OLD.id);
  END IF;

  -- Jugee sur le restaurant PROPRIETAIRE (OLD), comme les autres gardes.
  IF v_hors_cuisine AND NOT v_offert_autorise
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
  THEN
    RAISE EXCEPTION
      'Encaisser, annuler, changer la note d''une table ou mettre sur une ardoise exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  IF v_annulation
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.cancel')
     AND NOT private.autorisation_de_la_transaction('cancel', OLD.id)
  THEN
    RAISE EXCEPTION
      'Annuler une commande exige le droit d''annuler ou la validation d''un responsable'
      USING ERRCODE = '42501', HINT = 'annulation_exige_validation';
  END IF;

  -- B138: offrir ou rembourser exige l'autorite sur l'argent (regle reprise de
  -- l'ancien WITH CHECK de la politique UPDATE), sauf l'offert autorise du lot
  -- 3. Sur une commande deja offerte ou remboursee, seul le suivi de cuisine
  -- reste libre: toute autre colonne, ou l'annulation, exige aussi cette
  -- autorite.
  IF (v_argent_avant OR v_argent_apres)
     AND (NOT v_argent_avant OR v_hors_cuisine OR v_annulation)
     AND NOT v_offert_autorise
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Offrir, rembourser ou modifier une commande offerte ou remboursee exige l''autorite sur l''argent'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- Annuler une commande dont de l'argent reste en caisse : `orders.refund`
-- entier (au lieu des quatre droits). Pas de code ici : rembourser d'abord.
CREATE OR REPLACE FUNCTION public.exiger_registre_rembourse_pour_annuler()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_status text;
  v_payment_status text;
  v_total bigint;
  v_tip bigint;
  v_tenant uuid;
  v_du numeric;
  v_net numeric;
BEGIN
  -- Lu a la validation de la transaction, pas au moment de l'ecriture.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NULL;
  END IF;

  -- Etat COURANT: si la meme transaction a fait repartir la commande d'un
  -- autre statut, il n'y a plus d'annulation a juger.
  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.tenant_id
    INTO v_status, v_payment_status, v_total, v_tip, v_tenant
    FROM public.orders o
   WHERE o.id = NEW.id;

  IF FOUND THEN
    IF v_status IS DISTINCT FROM 'cancelled' THEN
      RETURN NULL;
    END IF;
  ELSE
    -- Ligne invisible ou supprimee dans la meme transaction: on juge sur la
    -- valeur ecrite. Ferme par defaut.
    v_payment_status := NEW.payment_status;
    v_total := NEW.total;
    v_tip := NEW.tip_amount;
    v_tenant := NEW.tenant_id;
  END IF;

  v_du := coalesce(v_total, 0) + coalesce(v_tip, 0);

  -- Meme calcul que exiger_registre_pour_paid (20261124100000).
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount
                           WHEN p.status = 'completed' THEN p.amount
                           ELSE 0 END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = NEW.id
     AND p.tenant_id = v_tenant;

  -- Regle 1: commande reglee. Il faut un remboursement, quel que soit le role.
  IF v_payment_status = 'paid' OR v_net >= greatest(v_du, 1) THEN
    RAISE EXCEPTION
      'Une commande payee ne s''annule pas: il faut d''abord la rembourser'
      USING ERRCODE = '42501',
            HINT = 'orders_annulation_exige_remboursement';
  END IF;

  -- Regle 2: de l'argent reste en caisse. Decision de qui peut rembourser
  -- (lot 3 : `orders.refund` entier, au lieu des quatre droits d'argent).
  IF v_net > 0 AND NOT public.has_tenant_write_permission(v_tenant, 'orders.refund') THEN
    RAISE EXCEPTION
      'Annuler une commande dont l''argent est encore en caisse exige le droit de rembourser'
      USING ERRCODE = '42501',
            HINT = 'orders_annulation_exige_autorite_argent';
  END IF;

  RETURN NULL;
END;
$$;

-- Annuler : RPC INVOKER (tous les declencheurs de `orders` restent appliques).
-- Avec une autorisation, elle est consommee DANS la transaction de l'UPDATE.
-- Rend vrai seulement si CET appel a annule (memes filtres que cancelOrder).
CREATE OR REPLACE FUNCTION public.annuler_commande(
  p_order_id uuid, p_tenant_id uuid, p_autorisation uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF p_autorisation IS NOT NULL THEN
    PERFORM public.utiliser_autorisation(p_autorisation, 'cancel', p_tenant_id, p_order_id);
  END IF;
  UPDATE public.orders o
     SET status = 'cancelled'
   WHERE o.id = p_order_id
     AND o.tenant_id = p_tenant_id
     AND o.status <> 'cancelled'
     AND (o.payment_status IS NULL OR o.payment_status <> 'paid');
  RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.annuler_commande(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.annuler_commande(uuid, uuid, uuid) TO authenticated;

-- Offrir (remise de 100 %) : RPC INVOKER, memes declencheurs. Rend vrai si CET
-- appel a offert. L'auteur est la ligne de membre de l'appelant.
CREATE OR REPLACE FUNCTION public.offrir_commande(
  p_order_id uuid, p_tenant_id uuid, p_reason text, p_autorisation uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
DECLARE
  v_motif text := btrim(coalesce(p_reason, ''));
BEGIN
  IF length(v_motif) < 1 OR length(v_motif) > 500 THEN
    RAISE EXCEPTION 'Motif requis' USING ERRCODE = '22023';
  END IF;
  IF p_autorisation IS NOT NULL THEN
    PERFORM public.utiliser_autorisation(p_autorisation, 'discount', p_tenant_id, p_order_id);
  END IF;
  UPDATE public.orders o
     SET payment_status = 'comp',
         is_comp = true,
         comp_reason = v_motif,
         comped_by = private.ma_ligne_membre(p_tenant_id),
         comped_at = now(),
         comp_amount = coalesce(o.total, 0) + coalesce(o.tip_amount, 0)
   WHERE o.id = p_order_id
     AND o.tenant_id = p_tenant_id
     AND o.payment_status = 'pending'
     AND o.status <> 'cancelled';
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.offrir_commande(uuid, uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offrir_commande(uuid, uuid, text, uuid) TO authenticated;

-- Rembourser : `orders.refund` entier, ou borne + autorisation consommee dans la
-- transaction. Nouvelle signature (p_autorisation) : l'ancienne est REMPLACEE,
-- un appel de l'ancien code (6 arguments nommes) retombe sur le defaut NULL.
-- Corps de 20261204130100 sinon inchange (recalcul et marque de caisse), avec
-- deux corrections : search_path vide (noms qualifies), et l'idempotence jugee
-- AVANT la consommation de l'autorisation (un rejeu reseau du meme geste
-- rendait sinon 42501, l'autorisation ayant deja servi au premier envoi).
DROP FUNCTION IF EXISTS public.record_refund(uuid, uuid, numeric, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public.record_refund(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount numeric,
  p_method text,
  p_created_by uuid DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_autorisation uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_total      numeric;
  v_tip        numeric;
  v_net        numeric;
  v_payment_id uuid;
  v_actor      uuid;
  v_entier     boolean;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero'
      USING ERRCODE = 'check_violation';
  END IF;

  IF auth.role() = 'service_role' OR public.is_super_admin() THEN
    v_actor := p_created_by;
    v_entier := true;
  ELSE
    SELECT a.id INTO v_actor
    FROM public.admin_users AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND a.tenant_id = p_tenant_id
      AND a.is_active IS TRUE
      AND a.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'access denied: no active membership for tenant %', p_tenant_id
        USING ERRCODE = '42501';
    END IF;
    v_entier := public.has_tenant_write_permission(p_tenant_id, 'orders.refund');
  END IF;

  -- Idempotence D'ABORD. Pour le niveau borne, seul un rejeu de SON propre
  -- remboursement de CETTE commande est rendu (aucune autre ligne n'est
  -- revelee) ; sinon on continue, et la consommation juge l'autorisation.
  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id INTO v_payment_id
    FROM public.payments AS p
    WHERE p.tenant_id = p_tenant_id
      AND p.client_request_id = p_client_request_id
      AND (v_entier
           OR (p.order_id = p_order_id AND p.status = 'refunded' AND p.created_by = v_actor));
    IF FOUND THEN
      RETURN v_payment_id;
    END IF;
  END IF;

  IF NOT v_entier THEN
    IF p_autorisation IS NULL
       OR private.consommer_autorisation(p_autorisation, 'refund', p_tenant_id, p_order_id,
                                         NULL, ceil(p_amount)::bigint) IS NULL THEN
      RAISE EXCEPTION 'access denied: refund requires the refund permission or a manager validation'
        USING ERRCODE = '42501', HINT = 'remboursement_exige_validation';
    END IF;
  END IF;

  SELECT o.total, COALESCE(o.tip_amount, 0)
    INTO v_total, v_tip
  FROM public.orders AS o
  WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
  FROM public.payments AS p
  WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;

  IF p_amount > v_net THEN
    RAISE EXCEPTION 'Le montant du remboursement depasse le montant encaisse'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, p_amount, p_method, 'refunded', v_actor, p_client_request_id)
  RETURNING id INTO v_payment_id;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    UPDATE public.orders AS o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_refund(uuid, uuid, numeric, text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund(uuid, uuid, numeric, text, uuid, uuid, uuid)
  TO authenticated, service_role;

-- Coupon a la caisse (B.4) : `claim_coupon_usage` et `unclaim_coupon_usage`
-- ne sont executables que par le role service (privilege EXECUTE), donc jamais
-- sous jeton d'employe : leur garde interne n'est pas touchee. La route de caisse
-- exige `orders.discount` entier ou une autorisation consommee avec le client
-- DE L'EMPLOYE (`utiliser_autorisation`) avant de reserver le coupon.

-- Supprimer une commande impayee (F.5) : `orders.cancel` entier, jamais par
-- code (la suppression efface la trace, l'annulation la garde).
-- Les noms historiques des politiques sont gardes (tests et documents les
-- citent) ; seul le droit change.
ALTER POLICY "Money managers can delete own tenant orders" ON public.orders
  USING (public.has_tenant_write_permission(tenant_id, 'orders.cancel')
         AND NOT private.commande_a_un_paiement(id));
ALTER POLICY "Money managers can delete own tenant order items" ON public.order_items
  USING (public.has_tenant_write_permission(tenant_id, 'orders.cancel')
         AND EXISTS (SELECT 1 FROM public.orders o
                      WHERE o.id = order_items.order_id
                        AND o.tenant_id = order_items.tenant_id
                        AND NOT private.commande_a_un_paiement(o.id)));

-- ===========================================================================
-- 6. Sessions de caisse et comptage a l'aveugle (B.7, F.7, F.8, F.9)
-- ===========================================================================

-- Fond de caisse par defaut, regle par le gerant (`cash.close`). Lu et ecrit
-- par les seules fonctions ci-dessous.
CREATE TABLE IF NOT EXISTS private.reglages_caisse (
  tenant_id   uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  fond_defaut bigint NOT NULL DEFAULT 0 CHECK (fond_defaut >= 0 AND fond_defaut <= 100000000000),
  modifie_le  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.reglages_caisse ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.reglages_caisse FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'counted', 'closed')),
  opened_by       uuid NOT NULL REFERENCES public.admin_users(id),
  opened_at       timestamptz NOT NULL DEFAULT now(),
  opening_float   bigint NOT NULL CHECK (opening_float >= 0),
  counted_by      uuid REFERENCES public.admin_users(id),
  counted_at      timestamptz,
  counted_amount  bigint CHECK (counted_amount >= 0),
  closed_by       uuid REFERENCES public.admin_users(id),
  closed_at       timestamptz,
  expected_amount bigint,
  variance        bigint,
  close_note      text CHECK (char_length(close_note) <= 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_une_ouverte ON public.cash_sessions (tenant_id)
  WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS cash_sessions_tenant_opened_idx ON public.cash_sessions (tenant_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS cash_sessions_opened_by_idx ON public.cash_sessions (opened_by);
CREATE INDEX IF NOT EXISTS cash_sessions_counted_by_idx ON public.cash_sessions (counted_by);
CREATE INDEX IF NOT EXISTS cash_sessions_closed_by_idx ON public.cash_sessions (closed_by);
ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_sessions FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.cash_sessions FROM authenticated;
GRANT SELECT ON public.cash_sessions TO authenticated;
GRANT ALL ON public.cash_sessions TO service_role;

-- Lecture : le gerant (`cash.close`) et qui lit l'argent (`reports.money`).
-- Le caissier (`cash.count` seul) ne lit JAMAIS la table : ni l'attendu ni
-- l'ecart (F.8).
CREATE POLICY cash_sessions_select ON public.cash_sessions FOR SELECT TO authenticated
  USING (tenant_id = ANY ((SELECT public.tenants_avec_droit('cash.close'))::uuid[])
         OR tenant_id = ANY ((SELECT public.tenants_avec_droit('reports.money'))::uuid[]));
CREATE POLICY cash_sessions_insert ON public.cash_sessions FOR INSERT TO authenticated WITH CHECK (false);
CREATE POLICY cash_sessions_update ON public.cash_sessions FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY cash_sessions_delete ON public.cash_sessions FOR DELETE TO authenticated USING (false);

-- Especes nettes du restaurant dans une fenetre (encaisse - rembourse).
CREATE OR REPLACE FUNCTION private.especes_nettes(p_tenant uuid, p_depuis timestamptz, p_jusqu timestamptz)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount
                           WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0)::bigint
    FROM public.payments p
   WHERE p.tenant_id = p_tenant
     AND p.method = 'cash'
     AND p.created_at >= p_depuis
     AND (p_jusqu IS NULL OR p.created_at < p_jusqu);
$function$;
REVOKE ALL ON FUNCTION private.especes_nettes(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.regler_fond_caisse(p_tenant uuid, p_fond bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_ancien bigint;
BEGIN
  IF NOT public.has_tenant_write_permission(p_tenant, 'cash.close') THEN
    RAISE EXCEPTION 'Seul le gerant regle le fond de caisse' USING ERRCODE = '42501';
  END IF;
  IF p_fond IS NULL OR p_fond < 0 OR p_fond > 100000000000 THEN
    RAISE EXCEPTION 'Fond de caisse invalide' USING ERRCODE = '22023';
  END IF;
  SELECT r.fond_defaut INTO v_ancien FROM private.reglages_caisse r WHERE r.tenant_id = p_tenant;
  INSERT INTO private.reglages_caisse (tenant_id, fond_defaut, modifie_le)
  VALUES (p_tenant, p_fond, now())
  ON CONFLICT (tenant_id) DO UPDATE SET fond_defaut = EXCLUDED.fond_defaut, modifie_le = now();
  PERFORM private.journaliser(p_tenant, 'cash_float_changed', 'tenant', p_tenant,
                              jsonb_build_object('ancien', coalesce(v_ancien, 0), 'nouveau', p_fond));
END;
$function$;
REVOKE ALL ON FUNCTION public.regler_fond_caisse(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regler_fond_caisse(uuid, bigint) TO authenticated;

-- Ouvrir la caisse. Le caissier ouvre avec le fond par defaut ; seul le gerant
-- (`cash.close`) change le fond du jour (F.7). Une caisse ouverte par restaurant.
CREATE OR REPLACE FUNCTION public.ouvrir_caisse(p_tenant uuid, p_fond bigint DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_moi uuid := private.ma_ligne_membre(p_tenant);
  v_gerant boolean := public.has_tenant_write_permission(p_tenant, 'cash.close');
  v_defaut bigint;
  v_fond bigint;
  v_id uuid;
BEGIN
  IF v_moi IS NULL
     OR NOT (v_gerant OR public.has_tenant_write_permission(p_tenant, 'cash.count')) THEN
    RAISE EXCEPTION 'Ouvrir la caisse exige le droit de compter la caisse' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce((SELECT r.fond_defaut FROM private.reglages_caisse r WHERE r.tenant_id = p_tenant), 0)
    INTO v_defaut;
  v_fond := coalesce(p_fond, v_defaut);
  IF v_fond < 0 OR v_fond > 100000000000 THEN
    RAISE EXCEPTION 'Fond de caisse invalide' USING ERRCODE = '22023';
  END IF;
  IF v_fond <> v_defaut AND NOT v_gerant THEN
    RAISE EXCEPTION 'Seul le gerant change le fond du jour'
      USING ERRCODE = '42501', HINT = 'fond_reserve_gerant';
  END IF;
  BEGIN
    INSERT INTO public.cash_sessions (tenant_id, opened_by, opening_float)
    VALUES (p_tenant, v_moi, v_fond)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Une caisse est deja ouverte pour ce restaurant'
      USING ERRCODE = '22023', HINT = 'caisse_deja_ouverte';
  END;
  PERFORM private.journaliser(p_tenant, 'cash_session_opened', 'cash_session', v_id,
                              jsonb_build_object('fond', v_fond));
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.ouvrir_caisse(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ouvrir_caisse(uuid, bigint) TO authenticated;

-- Etat de la caisse pour le caissier : JAMAIS l'attendu ni l'ecart.
CREATE OR REPLACE FUNCTION public.ma_caisse(p_tenant uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_defaut bigint;
BEGIN
  IF private.ma_ligne_membre(p_tenant) IS NULL
     OR NOT (public.has_tenant_write_permission(p_tenant, 'cash.count')
             OR public.has_tenant_write_permission(p_tenant, 'cash.close')) THEN
    RAISE EXCEPTION 'Acces a la caisse refuse' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce((SELECT r.fond_defaut FROM private.reglages_caisse r WHERE r.tenant_id = p_tenant), 0)
    INTO v_defaut;
  SELECT * INTO v_s FROM public.cash_sessions s
   WHERE s.tenant_id = p_tenant AND s.status <> 'closed';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('session', NULL, 'fond_defaut', v_defaut);
  END IF;
  RETURN jsonb_build_object(
    'fond_defaut', v_defaut,
    'session', jsonb_build_object(
      'id', v_s.id, 'status', v_s.status, 'opened_at', v_s.opened_at,
      'opened_by_nom', private.nom_membre(v_s.opened_by), 'opening_float', v_s.opening_float,
      'compte', v_s.status = 'counted', 'counted_at', v_s.counted_at));
END;
$function$;
REVOKE ALL ON FUNCTION public.ma_caisse(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ma_caisse(uuid) TO authenticated;

-- Une seule declaration (F.9). Ne rend rien sur l'attendu.
CREATE OR REPLACE FUNCTION public.declarer_comptage(p_session uuid, p_montant bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session FOR UPDATE;
  IF NOT FOUND OR private.ma_ligne_membre(v_s.tenant_id) IS NULL
     OR NOT (public.has_tenant_write_permission(v_s.tenant_id, 'cash.count')
             OR public.has_tenant_write_permission(v_s.tenant_id, 'cash.close')) THEN
    RAISE EXCEPTION 'Comptage refuse' USING ERRCODE = '42501';
  END IF;
  IF p_montant IS NULL OR p_montant < 0 OR p_montant > 100000000000 THEN
    RAISE EXCEPTION 'Montant compte invalide' USING ERRCODE = '22023';
  END IF;
  IF v_s.status <> 'open' THEN
    RAISE EXCEPTION 'La caisse est deja comptee : un nouveau comptage se demande au gerant'
      USING ERRCODE = '22023', HINT = 'deja_comptee';
  END IF;
  UPDATE public.cash_sessions s
     SET status = 'counted', counted_by = private.ma_ligne_membre(v_s.tenant_id),
         counted_at = now(), counted_amount = p_montant
   WHERE s.id = p_session;
  PERFORM private.journaliser(v_s.tenant_id, 'cash_counted', 'cash_session', p_session,
                              jsonb_build_object('montant_declare', p_montant));
END;
$function$;
REVOKE ALL ON FUNCTION public.declarer_comptage(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declarer_comptage(uuid, bigint) TO authenticated;

-- Le gerant demande un nouveau comptage (journalise avec l'ancienne valeur).
CREATE OR REPLACE FUNCTION public.refaire_comptage(p_session uuid, p_motif text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_motif text := btrim(coalesce(p_motif, ''));
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session FOR UPDATE;
  IF NOT FOUND OR NOT public.has_tenant_write_permission(v_s.tenant_id, 'cash.close') THEN
    RAISE EXCEPTION 'Seul le gerant demande un nouveau comptage' USING ERRCODE = '42501';
  END IF;
  IF length(v_motif) < 3 OR length(v_motif) > 500 THEN
    RAISE EXCEPTION 'Motif requis (3 a 500 caracteres)' USING ERRCODE = '22023';
  END IF;
  IF v_s.status <> 'counted' THEN
    RAISE EXCEPTION 'Aucun comptage a refaire' USING ERRCODE = '22023', HINT = 'pas_de_comptage';
  END IF;
  UPDATE public.cash_sessions s
     SET status = 'open', counted_by = NULL, counted_at = NULL, counted_amount = NULL
   WHERE s.id = p_session;
  PERFORM private.journaliser(v_s.tenant_id, 'cash_recount_requested', 'cash_session', p_session,
                              jsonb_build_object('motif', v_motif),
                              jsonb_build_object('counted_amount', v_s.counted_amount,
                                                 'counted_by', v_s.counted_by,
                                                 'counted_at', v_s.counted_at));
END;
$function$;
REVOKE ALL ON FUNCTION public.refaire_comptage(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refaire_comptage(uuid, text) TO authenticated;

-- Apercu du gerant avant cloture : attendu, compte, ecart, et les especes
-- arrivees APRES le comptage (file hors ligne d'un autre appareil).
CREATE OR REPLACE FUNCTION public.apercu_caisse(p_session uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_attendu bigint;
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session;
  IF NOT FOUND OR NOT public.has_tenant_write_permission(v_s.tenant_id, 'cash.close') THEN
    RAISE EXCEPTION 'Apercu reserve au gerant' USING ERRCODE = '42501';
  END IF;
  IF v_s.status = 'closed' THEN
    RETURN jsonb_build_object('attendu', v_s.expected_amount, 'compte', v_s.counted_amount,
                              'ecart', v_s.variance, 'especes_apres_comptage', 0);
  END IF;
  v_attendu := v_s.opening_float
               + private.especes_nettes(v_s.tenant_id, v_s.opened_at, coalesce(v_s.counted_at, now()));
  RETURN jsonb_build_object(
    'attendu', v_attendu,
    'compte', v_s.counted_amount,
    'ecart', CASE WHEN v_s.counted_amount IS NOT NULL THEN v_s.counted_amount - v_attendu END,
    'especes_apres_comptage',
      CASE WHEN v_s.counted_at IS NULL THEN 0
           ELSE private.especes_nettes(v_s.tenant_id, v_s.counted_at, NULL) END);
END;
$function$;
REVOKE ALL ON FUNCTION public.apercu_caisse(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apercu_caisse(uuid) TO authenticated;

-- Cloture par le gerant. Caisse non comptee : il saisit lui-meme le compte.
CREATE OR REPLACE FUNCTION public.cloturer_caisse(
  p_session uuid, p_montant bigint DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_s public.cash_sessions%ROWTYPE;
  v_moi uuid;
  v_compte bigint;
  v_counted_at timestamptz;
  v_attendu bigint;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO v_s FROM public.cash_sessions s WHERE s.id = p_session FOR UPDATE;
  IF NOT FOUND OR NOT public.has_tenant_write_permission(v_s.tenant_id, 'cash.close') THEN
    RAISE EXCEPTION 'Seul le gerant cloture la caisse' USING ERRCODE = '42501';
  END IF;
  IF v_s.status = 'closed' THEN
    RAISE EXCEPTION 'Caisse deja cloturee' USING ERRCODE = '22023', HINT = 'deja_cloturee';
  END IF;
  IF v_note IS NOT NULL AND length(v_note) > 500 THEN
    RAISE EXCEPTION 'Note trop longue' USING ERRCODE = '22023';
  END IF;
  v_moi := private.ma_ligne_membre(v_s.tenant_id);
  IF v_s.status = 'counted' THEN
    IF p_montant IS NOT NULL THEN
      RAISE EXCEPTION 'La caisse est deja comptee : demandez un nouveau comptage pour corriger'
        USING ERRCODE = '22023', HINT = 'deja_comptee';
    END IF;
    v_compte := v_s.counted_amount;
    v_counted_at := v_s.counted_at;
  ELSE
    IF p_montant IS NULL OR p_montant < 0 OR p_montant > 100000000000 THEN
      RAISE EXCEPTION 'Saisissez le montant compte' USING ERRCODE = '22023', HINT = 'montant_requis';
    END IF;
    v_compte := p_montant;
    v_counted_at := now();
  END IF;
  v_attendu := v_s.opening_float + private.especes_nettes(v_s.tenant_id, v_s.opened_at, v_counted_at);
  UPDATE public.cash_sessions s
     SET status = 'closed',
         counted_by = coalesce(s.counted_by, v_moi),
         counted_at = v_counted_at,
         counted_amount = v_compte,
         closed_by = v_moi,
         closed_at = now(),
         expected_amount = v_attendu,
         variance = v_compte - v_attendu,
         close_note = v_note
   WHERE s.id = p_session;
  PERFORM private.journaliser(v_s.tenant_id, 'cash_session_closed', 'cash_session', p_session,
                              jsonb_build_object('attendu', v_attendu, 'compte', v_compte,
                                                 'ecart', v_compte - v_attendu, 'note', v_note));
  RETURN jsonb_build_object('attendu', v_attendu, 'compte', v_compte, 'ecart', v_compte - v_attendu);
END;
$function$;
REVOKE ALL ON FUNCTION public.cloturer_caisse(uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cloturer_caisse(uuid, bigint, text) TO authenticated;

-- Liste des sessions pour l'ecran du gerant, avec les noms (lecture directe de
-- la table pour les montants, sous RLS ; les noms viennent d'ici).
CREATE OR REPLACE FUNCTION public.sessions_caisse(p_tenant uuid, p_limite integer DEFAULT 30)
RETURNS TABLE (id uuid, status text, opened_at timestamptz, opened_by_nom text,
               opening_float bigint, counted_at timestamptz, counted_by_nom text,
               counted_amount bigint, closed_at timestamptz, closed_by_nom text,
               expected_amount bigint, variance bigint, close_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NOT public.has_tenant_write_permission(p_tenant, 'cash.close') THEN
    RAISE EXCEPTION 'Historique de caisse reserve au gerant' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT s.id, s.status, s.opened_at, private.nom_membre(s.opened_by), s.opening_float,
         s.counted_at, private.nom_membre(s.counted_by), s.counted_amount,
         s.closed_at, private.nom_membre(s.closed_by), s.expected_amount, s.variance, s.close_note
    FROM public.cash_sessions s
   WHERE s.tenant_id = p_tenant
   ORDER BY s.opened_at DESC
   LIMIT least(greatest(coalesce(p_limite, 30), 1), 100);
END;
$function$;
REVOKE ALL ON FUNCTION public.sessions_caisse(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sessions_caisse(uuid, integer) TO authenticated;

-- ===========================================================================
-- 7. La journee de service reste l'heure reglable (F.10) : pas de changement
--    de corps de private.journees_caisse.
-- ===========================================================================
COMMENT ON FUNCTION private.journees_caisse() IS
  'Debut de la journee de service par restaurant (heure reglable, 06:00 par defaut). Lot 3, decision F.10 : NE suit PAS la session de caisse (public.cash_sessions).';

COMMIT;

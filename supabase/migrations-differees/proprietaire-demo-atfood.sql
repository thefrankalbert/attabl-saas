-- ===========================================================================
-- OPERATION DE DONNEES PONCTUELLE (production), PAS une migration : ce dossier
-- n'est lu par aucun outil de migration. Lancee, depuis le checkout principal, par
--   cd "$(git rev-parse --show-toplevel)" && bash scripts/roles-jour-j.sh proprietaire-demo
-- dans la MEME transaction que 20261205235000_octroi_proprietaire_par_operateur
-- (ou apres elle si elle est deja en place). Pas de BEGIN/COMMIT ici.
-- ===========================================================================
--
-- DECISION DU PROPRIETAIRE (2026-12-11, pre-vol MIG5) : la demo de la revue
-- Apple `atfood-demo-apple` reste ouverte, avec un proprietaire. Son unique
-- membre, l'ancien administrateur 9c910202-be7e-456f-a486-c3a3391f27a8
-- (postes {manager}, role historique 'admin'), recoit le poste owner.
--
-- VALEUR FINALE : postes = {owner}, comme tout proprietaire cree a
-- l'inscription (provision_signup_tenant). {owner,manager} n'apporterait rien :
-- owner porte deja tous les droits. Le declencheur aa_admin_users_sync_postes
-- recalcule role = role_depuis_postes({owner}) = 'owner' : la projection
-- role <-> postes reste exacte (controle 7 du pre-vol), et la ligne quitte
-- role = 'admin' (le controle 6 du pre-vol, qui attend {manager} pour chaque
-- ligne 'admin', ne la liste donc plus).
--
-- REFUS (exception, donc transaction annulee) si l'etat de depart n'est pas
-- EXACTEMENT : ligne 9c910202 active, vivante, sans drapeau de plateforme,
-- postes {manager}, sur le restaurant vivant `atfood-demo-apple`, qui n'a
-- aucun proprietaire vivant. Rien n'est supprime.
SET LOCAL lock_timeout = '5s';

DO $octroi$
DECLARE
  c_id constant uuid := '9c910202-be7e-456f-a486-c3a3391f27a8';
  v_tenant uuid;
  v_n int;
BEGIN
  SELECT a.tenant_id INTO v_tenant
    FROM public.admin_users AS a
    JOIN public.tenants AS t ON t.id = a.tenant_id
   WHERE a.id = c_id
     AND t.slug = 'atfood-demo-apple' AND t.deleted_at IS NULL
     AND a.postes = '{manager}'::text[]
     AND a.is_active IS TRUE AND a.deleted_at IS NULL
     AND a.is_super_admin IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM public.admin_users AS o
                      WHERE o.tenant_id = a.tenant_id AND 'owner' = ANY (o.postes)
                        AND o.deleted_at IS NULL);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'proprietaire-demo refuse : etat de depart different de celui attendu (ligne %, atfood-demo-apple, {manager}, active, aucun proprietaire vivant). Rien applique.', c_id;
  END IF;

  PERFORM pg_catalog.set_config('attabl.octroi_proprietaire', c_id::text, true);
  UPDATE public.admin_users SET postes = '{owner}'::text[] WHERE id = c_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM pg_catalog.set_config('attabl.octroi_proprietaire', '', true);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'proprietaire-demo refuse : % ligne(s) modifiee(s) au lieu de 1. Rien applique.', v_n;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.admin_users AS a
                  WHERE a.id = c_id AND a.tenant_id = v_tenant AND a.postes = '{owner}'::text[]
                    AND a.is_active IS TRUE AND a.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'proprietaire-demo refuse : ligne % pas proprietaire apres l''octroi. Rien applique.', c_id;
  END IF;
END
$octroi$;

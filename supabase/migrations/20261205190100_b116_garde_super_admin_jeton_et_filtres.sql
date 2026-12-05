-- B116 (revue ligne par ligne, rapport L108) : declencheur anti elevation
-- `prevent_super_admin_elevation` sur admin_users.
--
-- CORPS REMPLACE. Le corps stocke en production (relu par pg_get_functiondef,
-- identique a supabase/schema.sql et a la migration 20260420020000, la plus
-- recente qui le cree) avait deux defauts :
--   1. le service_role n'etait reconnu que par l'ancien reglage
--      `request.jwt.claim.role`. PostgREST recent ne remplit plus que
--      `request.jwt.claims` (json). Echec FERME (le service_role etait traite
--      comme un appelant ordinaire), pas une faille ;
--   2. l'appelant super_admin etait reconnu par
--      `select is_super_admin from admin_users where user_id = auth.uid() limit 1`,
--      sans filtre `is_active` ni `deleted_at`, et LIMIT 1 sans tri : un
--      ex-super_admin desactive ou supprime gardait le pouvoir d'accorder et de
--      retirer le drapeau, et un compte a plusieurs lignes tombait sur une
--      ligne au hasard.
--
-- CORRECTION. Service_role reconnu par `request.jwt.claims ->> 'role'` OU par
-- l'ancien reglage (les deux, pour ne casser ni un PostgREST ancien ni les
-- tests qui posent l'ancien reglage). Appelant super_admin = EXISTS d'une ligne
-- `is_super_admin = true AND is_active AND deleted_at IS NULL` (toutes ses
-- lignes, pas une au hasard). Les trois chemins (INSERT, octroi, retrait)
-- gardent exactement leur forme, leurs messages et leur code 42501.
--
-- ELARGISSEMENT ASSUME (et seul) : un appel service_role qui ne portait que
-- `request.jwt.claims` etait refuse a tort s'il touchait au drapeau ; il passe
-- desormais, comme le prevoyait la conception d'origine ("Service role
-- bypasses"). Le code applicatif n'octroie pas le drapeau aujourd'hui.
--
-- RESSERREMENT : un super_admin desactive ou supprime ne peut plus octroyer ni
-- retirer le drapeau.
--
-- SESSION SANS JETON (migration par psql en role postgres) : aucun des deux
-- reglages n'est pose, auth.uid() est NULL, donc REFUS si l'ecriture touche au
-- drapeau, comme avant. Pas d'elargissement : une migration qui doit poser le
-- drapeau pose explicitement `request.jwt.claim.role = 'service_role'` (ce que
-- font deja les tests pgTAP), c'est un geste ecrit et relisible.
--
-- SECURITY DEFINER CONSERVE (justification). La regle du projet (un
-- declencheur de garde doit etre INVOKER) vise les gardes qui testent
-- `current_user` : en DEFINER il vaut toujours le proprietaire. Celui-ci ne lit
-- jamais `current_user` : il lit les reglages de la requete et `auth.uid()`,
-- que DEFINER ne change pas. Il doit en revanche lire admin_users de facon
-- FIABLE, quel que soit le RLS de l'appelant : en INVOKER, la lecture passerait
-- par les politiques d'admin_users (elles-memes appuyees sur des fonctions qui
-- lisent admin_users) et un super_admin dont la ligne serait masquee par une
-- politique serait refuse, ou la lecture recurserait. search_path passe de
-- `public` a vide, noms qualifies.
--
-- Ne retire aucun acces au service_role ni a un super_admin actif. Rejouable :
-- CREATE OR REPLACE ; le declencheur existant (BEFORE INSERT OR UPDATE, nom
-- prevent_super_admin_elevation_trg) est recree a l'identique.
-- Retour arriere : supabase/retour-arriere/20261205190100_b116_garde_super_admin_jeton_et_filtres.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.prevent_super_admin_elevation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller_is_super_admin boolean := false;
  service_role_call boolean := false;
BEGIN
  BEGIN
    service_role_call := coalesce(
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role',
      false
    ) OR coalesce(
      current_setting('request.jwt.claim.role', true) = 'service_role',
      false
    );
  EXCEPTION WHEN OTHERS THEN
    service_role_call := false;
  END;

  IF service_role_call THEN
    RETURN NEW;
  END IF;

  -- Sorties rapides : rien ne touche au drapeau.
  IF TG_OP = 'INSERT' THEN
    -- IS NOT TRUE et non NOT : role NULL donnerait NOT NULL = NULL, donc pas
    -- de sortie, et un refus 42501 a la place de l'erreur NOT NULL attendue.
    IF (NEW.role = 'super_admin' OR NEW.is_super_admin = true) IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSIF (OLD.role IS NOT DISTINCT FROM NEW.role)
        AND (OLD.is_super_admin IS NOT DISTINCT FROM NEW.is_super_admin) THEN
    RETURN NEW;
  END IF;

  -- Appelant super_admin : une ligne ACTIVE et VIVANTE suffit (toutes ses
  -- lignes sont considerees, pas une au hasard).
  caller_is_super_admin := EXISTS (
    SELECT 1
      FROM public.admin_users AS au
     WHERE au.user_id = auth.uid()
       AND au.is_super_admin = true
       AND au.is_active IS TRUE
       AND au.deleted_at IS NULL
  );

  -- INSERT : semer une ligne super_admin exige un appelant super_admin actif.
  IF TG_OP = 'INSERT' THEN
    IF NOT caller_is_super_admin THEN
      RAISE EXCEPTION
        'Only super_admin users can create a super_admin row'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Octroi.
  IF ((NEW.role = 'super_admin' AND OLD.role IS DISTINCT FROM 'super_admin')
      OR (NEW.is_super_admin = true AND OLD.is_super_admin IS DISTINCT FROM true))
     AND NOT caller_is_super_admin THEN
    RAISE EXCEPTION
      'Only super_admin users can grant super_admin privileges'
      USING ERRCODE = '42501';
  END IF;

  -- Retrait.
  IF ((OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin')
      OR (OLD.is_super_admin = true AND NEW.is_super_admin IS DISTINCT FROM true))
     AND NOT caller_is_super_admin THEN
    RAISE EXCEPTION
      'Only super_admin users can revoke super_admin privileges'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_super_admin_elevation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_super_admin_elevation() TO service_role;

COMMENT ON FUNCTION public.prevent_super_admin_elevation() IS
  'Blocks callers that are not an ACTIVE, non deleted super_admin from seeding, granting or revoking super_admin (role or is_super_admin) on admin_users. service_role (request.jwt.claims role, or legacy request.jwt.claim.role) bypasses. B116, 20261205190100.';

DROP TRIGGER IF EXISTS prevent_super_admin_elevation_trg ON public.admin_users;
CREATE TRIGGER prevent_super_admin_elevation_trg
  BEFORE INSERT OR UPDATE ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION public.prevent_super_admin_elevation();

COMMIT;

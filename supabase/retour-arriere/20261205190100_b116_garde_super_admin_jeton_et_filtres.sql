-- Retour arriere de 20261205190100_b116_garde_super_admin_jeton_et_filtres.sql.
--
-- ATTENTION DEPUIS MIG5 (20261206020000) : le corps restaure ici lit
-- `admin_users.role`, colonne retiree par MIG5. Le jouer seulement APRES le
-- retour de MIG5 (supabase/retour-arriere/20261206020000_roles_lot4_c_retrait_role_et_jeton.sql) :
-- sinon toute ecriture sur admin_users echoue (le declencheur lit NEW.role).
--
-- PROCEDURE : appliquer ce fichier en entier. Il remet le corps d'origine
-- (migration 20260420020000, identique au corps stocke en production avant
-- B116). Aucun code ne depend du changement, ordre de deploiement indifferent.
--
-- Effet : le service_role n'est de nouveau reconnu que par l'ancien reglage
-- request.jwt.claim.role, et un super_admin desactive ou supprime retrouve le
-- pouvoir d'octroyer et de retirer le drapeau.
BEGIN;

CREATE OR REPLACE FUNCTION public.prevent_super_admin_elevation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_super_admin boolean := false;
  service_role_call boolean := false;
BEGIN
  -- Service role (webhooks, trusted server-side code) bypasses.
  BEGIN
    service_role_call := coalesce(
      current_setting('request.jwt.claim.role', true) = 'service_role',
      false
    );
  EXCEPTION WHEN OTHERS THEN
    service_role_call := false;
  END;

  IF service_role_call THEN
    RETURN NEW;
  END IF;

  -- INSERT path: any attempt to seed a super_admin row requires the caller to
  -- already be a super_admin.
  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'super_admin' OR NEW.is_super_admin = true THEN
      SELECT coalesce(
        (SELECT au.is_super_admin
           FROM admin_users au
           WHERE au.user_id = auth.uid()
           LIMIT 1),
        false
      ) INTO caller_is_super_admin;

      IF NOT caller_is_super_admin THEN
        RAISE EXCEPTION
          'Only super_admin users can create a super_admin row'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE path: fast exit when nothing changed.
  IF (OLD.role IS NOT DISTINCT FROM NEW.role)
     AND (OLD.is_super_admin IS NOT DISTINCT FROM NEW.is_super_admin) THEN
    RETURN NEW;
  END IF;

  -- Grant super_admin: require caller to already be super_admin.
  IF (NEW.role = 'super_admin' AND OLD.role IS DISTINCT FROM 'super_admin')
     OR (NEW.is_super_admin = true AND OLD.is_super_admin IS DISTINCT FROM true) THEN

    SELECT coalesce(
      (SELECT au.is_super_admin
         FROM admin_users au
         WHERE au.user_id = auth.uid()
         LIMIT 1),
      false
    ) INTO caller_is_super_admin;

    IF NOT caller_is_super_admin THEN
      RAISE EXCEPTION
        'Only super_admin users can grant super_admin privileges'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Revoke super_admin: same gate to avoid accidental self-demotion.
  IF (OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin')
     OR (OLD.is_super_admin = true AND NEW.is_super_admin IS DISTINCT FROM true) THEN

    SELECT coalesce(
      (SELECT au.is_super_admin
         FROM admin_users au
         WHERE au.user_id = auth.uid()
         LIMIT 1),
      false
    ) INTO caller_is_super_admin;

    IF NOT caller_is_super_admin THEN
      RAISE EXCEPTION
        'Only super_admin users can revoke super_admin privileges'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_super_admin_elevation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_super_admin_elevation() TO service_role;

COMMENT ON FUNCTION public.prevent_super_admin_elevation() IS
  'Blocks non-super_admin callers from granting or revoking super_admin
     role/is_super_admin flag via UPDATE. Service role bypasses.';

COMMIT;

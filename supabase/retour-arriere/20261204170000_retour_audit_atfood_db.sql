-- Retour arriere des migrations 20261204170000, 20261204170100 et 20261204170200.
-- A jouer a la main, apres sauvegarde, seulement si l'une d'elles casse un parcours.
--
-- ATTENTION DEPUIS MIG5 (20261206020000) : les corps restaures ici lisent
-- `admin_users.role`, colonne retiree par MIG5. Le jouer seulement APRES le
-- retour de MIG5 (supabase/retour-arriere/20261206020000_roles_lot4_c_retrait_role_et_jeton.sql),
-- sinon les fonctions reposees echouent a leur premier appel.
--
-- NE retire PAS account_deletion_requests ni request_account_deletion() : ils
-- existaient en production avant (application Atfood), la migration n'a fait
-- que les versionner. NE supprime PAS la trace account_deletion_log par
-- defaut : c'est une preuve ; la ligne DROP est commentee volontairement.
-- Le bucket menu-items garde ses limites : elles etaient deja en production.

BEGIN;

-- 20261204170000
DROP TABLE IF EXISTS public.mobile_app_config;

-- 20261204170100 : delete_my_account() sans la trace (corps de 20261128120000)
CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_blocking_tenant text;
  m record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'not_authenticated';
  END IF;

  -- Platform operators are never deleted from a tenant app.
  IF EXISTS (SELECT 1 FROM admin_users WHERE user_id = v_uid AND (is_super_admin IS TRUE OR role = 'super_admin')) THEN
    RETURN 'platform_account';
  END IF;

  -- Owner of a restaurant group: the group would cascade-delete.
  IF EXISTS (SELECT 1 FROM restaurant_groups WHERE owner_user_id = v_uid) THEN
    RETURN 'group_owner';
  END IF;

  -- Sole active owner of a live restaurant: deleting would orphan (or wipe) the restaurant.
  SELECT t.name INTO v_blocking_tenant
  FROM admin_users au
  JOIN tenants t ON t.id = au.tenant_id
  WHERE au.user_id = v_uid AND au.role = 'owner' AND t.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM admin_users o
      WHERE o.tenant_id = au.tenant_id AND o.user_id <> v_uid AND o.role = 'owner'
        AND o.is_active IS TRUE AND o.deleted_at IS NULL
    )
  LIMIT 1;
  IF v_blocking_tenant IS NOT NULL THEN
    RETURN 'sole_owner:' || v_blocking_tenant;
  END IF;

  -- Leave every restaurant the way the web removes a member (delete_admin_user_atomic, else-branch).
  FOR m IN SELECT id, tenant_id FROM admin_users WHERE user_id = v_uid LOOP
    UPDATE admin_users SET created_by = NULL WHERE created_by = m.id AND tenant_id = m.tenant_id;
    UPDATE invitations SET invited_by = (
      SELECT id FROM admin_users
      WHERE tenant_id = m.tenant_id AND id <> m.id
      ORDER BY is_active DESC, (role = 'owner') DESC, created_at ASC
      LIMIT 1
    ) WHERE invited_by = m.id AND tenant_id = m.tenant_id;
    DELETE FROM admin_users WHERE id = m.id;
  END LOOP;

  -- References without ON DELETE: keep the restaurant's data, drop the link to the person.
  UPDATE menu_items SET image_uploaded_by = NULL WHERE image_uploaded_by = v_uid;
  UPDATE ai_credits_ledger SET user_id = NULL WHERE user_id = v_uid;
  DELETE FROM dish_photo_drafts WHERE created_by = v_uid;   -- the app removes their files first

  BEGIN
    DELETE FROM auth.users WHERE id = v_uid;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'account_deletion_blocked' USING ERRCODE = 'P0001';   -- rolls everything back
  END;
  RETURN 'deleted';
END;
$function$;
-- NE PAS supprimer account_deletion_log : c'est une preuve, ET le service web
-- (account-deletion.service.ts) refuse toute suppression sans trace : sans la
-- table, l'action web et POST /api/mobile/account-deletion repondent "failed".

-- 20261204170200
DROP POLICY IF EXISTS "Admins read own tenant drafts" ON public.dish_photo_drafts;
DROP POLICY IF EXISTS "Admins create own drafts" ON public.dish_photo_drafts;
DROP POLICY IF EXISTS "Admins update own tenant drafts" ON public.dish_photo_drafts;
DROP POLICY IF EXISTS "Admins delete own tenant drafts" ON public.dish_photo_drafts;
DROP POLICY IF EXISTS "Admins manage own tenant drafts" ON public.dish_photo_drafts;
CREATE POLICY "Admins manage own tenant drafts" ON public.dish_photo_drafts
  USING (public.has_tenant_write_permission(tenant_id, 'menu.edit'))
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'menu.edit'));

GRANT UPDATE ON public.dish_photo_drafts TO authenticated;
GRANT SELECT ON public.menu_items TO anon;

COMMIT;

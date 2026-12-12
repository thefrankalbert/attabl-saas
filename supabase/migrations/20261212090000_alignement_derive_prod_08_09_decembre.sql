-- Alignement du depot sur la production : derive des 08 et 09/12/2026.
--
-- POURQUOI. La table d'historique de la production porte six versions
-- (20261208150000, 20261208150100, 20261208150200, 20261209090000,
-- 20261209090100, 20261209090200) sans nom, sans SQL et sans fichier dans le
-- depot. Le proprietaire ne les a pas faites a la main. Elles ont pourtant
-- change la base. Tant que le depot les ignore, une base reconstruite a partir
-- du depot (tests pgTAP, staging, reprise apres sinistre) rouvrirait des
-- droits au visiteur anonyme que la production a deja retires.
--
-- CE QUE FAIT CE FICHIER. Il decrit l'etat REEL de la production, lu en
-- lecture seule le 2026-12-12 (pg_dump -s, pg_get_functiondef, relacl,
-- proacl, pg_default_acl, pg_policies). Rien n'est ouvert, tout est resserre :
--   1. get_tenant_by_slug et get_tenant_public_by_id : "is_active = true"
--      remplace par private.storefront_tenant_visible(t.id), meme regle que la
--      carte (politiques "Catalogue" du 14/11). Corps repris a l'identique.
--   2. Politique RESTRICTIVE "Annonces: restaurant visible ou membre" sur
--      announcements, meme modele que les politiques "Catalogue".
--   3. "Admins can read audit logs" (audit_log) et
--      "tenant_admins_can_view_invitations" (invitations) : TO authenticated.
--   4. anon perd tout droit sur admin_users, audit_log, orange_money_events,
--      wave_events.
--   5. anon perd EXECUTE sur get_my_inventory_tenant_ids, is_tenant_owner,
--      mfa_satisfait, tenant_permission_level, tenants_avec_droit.
--   6. Les trois fonctions de declencheur enforce_*_entitlement ne sont plus
--      executables que par postgres et service_role (ni PUBLIC, ni anon, ni
--      authenticated).
--   7. Privileges par defaut de postgres dans public : plus rien pour anon
--      (tables, sequences, fonctions). Une nouvelle table n'est donc lisible
--      par anon que par un GRANT explicite.
--   8. Privilege par defaut global de postgres : EXECUTE retire a PUBLIC sur
--      les fonctions futures (pg_default_acl, tous schemas). pg_dump --schema
--      ne sort pas ce reglage, d'ou son absence de supabase/schema.sql.
--
-- EN PRODUCTION CE FICHIER NE CHANGE RIEN, ET NE DOIT PAS Y ETRE APPLIQUE A LA
-- MAIN : chaque instruction y est deja vraie. Il est idempotent (CREATE OR
-- REPLACE, DROP POLICY IF EXISTS puis CREATE, ALTER POLICY, REVOKE) : le
-- rejouer deux fois donne le meme etat, verifie sur une base locale jetable.
--
-- Retour arriere : sans objet. Il remettrait le depot en desaccord avec la
-- production et rouvrirait des droits anonymes.

BEGIN;

-- ------------------------------------------------------------------ 1
-- Les deux corps sont stockes en production avec des fins de ligne CRLF
-- (\r\n), signe d'un envoi depuis un editeur web et non depuis ce depot. Pour
-- que le corps stocke soit identique octet pour octet, il est ecrit ici en LF
-- puis converti par replace() avant le CREATE OR REPLACE.
DO $do$
BEGIN
  EXECUTE format($f$CREATE OR REPLACE FUNCTION public.get_tenant_by_slug(p_slug text)
 RETURNS TABLE(id uuid, name text, slug text, logo_url text, currency text, tax_rate numeric, service_charge_rate numeric, enable_tax boolean, enable_service_charge boolean, establishment_type text, is_active boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS %L$f$, replace($body$
  SELECT
    t.id,
    t.name,
    t.slug,
    t.logo_url,
    t.currency,
    t.tax_rate,
    t.service_charge_rate,
    t.enable_tax,
    t.enable_service_charge,
    t.establishment_type,
    t.is_active
  FROM public.tenants t
  WHERE t.slug = p_slug
    AND private.storefront_tenant_visible(t.id)
  LIMIT 1;
$body$, E'\n', E'\r\n'));

  EXECUTE format($f$CREATE OR REPLACE FUNCTION public.get_tenant_public_by_id(p_id uuid)
 RETURNS TABLE(id uuid, name text, slug text, currency text, tax_rate numeric, service_charge_rate numeric, enable_tax boolean, enable_service_charge boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS %L$f$, replace($body$
  SELECT
    t.id,
    t.name,
    t.slug,
    t.currency,
    t.tax_rate,
    t.service_charge_rate,
    t.enable_tax,
    t.enable_service_charge
  FROM public.tenants t
  WHERE t.id = p_id
    AND private.storefront_tenant_visible(t.id)
  LIMIT 1;
$body$, E'\n', E'\r\n'));
END
$do$;

-- ------------------------------------------------------------------ 2
DROP POLICY IF EXISTS "Annonces: restaurant visible ou membre" ON public.announcements;
CREATE POLICY "Annonces: restaurant visible ou membre" ON public.announcements
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (
    tenant_id = ANY (public.get_my_tenant_ids_array())
    OR (SELECT public.is_super_admin())
    OR private.storefront_tenant_visible(tenant_id)
    OR private.viewer_owns_tenant_group(tenant_id)
  );

-- ------------------------------------------------------------------ 3
ALTER POLICY "Admins can read audit logs" ON public.audit_log TO authenticated;
ALTER POLICY "tenant_admins_can_view_invitations" ON public.invitations TO authenticated;

-- ------------------------------------------------------------------ 4
REVOKE ALL ON public.admin_users, public.audit_log, public.orange_money_events, public.wave_events FROM anon;

-- ------------------------------------------------------------------ 5
REVOKE EXECUTE ON FUNCTION
  public.get_my_inventory_tenant_ids(),
  public.is_tenant_owner(uuid),
  public.mfa_satisfait(),
  public.tenant_permission_level(uuid, text),
  public.tenants_avec_droit(text, text)
FROM anon;

-- ------------------------------------------------------------------ 6
REVOKE ALL ON FUNCTION
  public.enforce_kds_entitlement(),
  public.enforce_recipes_entitlement(),
  public.enforce_stock_movement_entitlement()
FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 7
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

-- ------------------------------------------------------------------ 8
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMIT;

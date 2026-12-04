-- ===========================================================================
-- Suppression de compte : objets versionnes et trace de chaque suppression.
--
-- 1. VERSIONNER (audit K6.6, L14). La table account_deletion_requests et la
--    fonction request_account_deletion() existent en production depuis
--    l'application Atfood, appliquees a la main depuis
--    ATFoods/docs/app-store/account-deletion-request.sql, sans fichier dans ce
--    depot. Elles sont reprises ici A L'IDENTIQUE : corps de la fonction relu
--    en production le 2026-12-04 (pg_get_functiondef), memes colonnes, meme
--    cle, memes droits (aucun pour anon et authenticated sur la table,
--    EXECUTE pour authenticated seulement sur la fonction). Aucun changement
--    de comportement.
--
-- 2. TRACER (audit Q12). Une suppression de compte ne laissait aucune trace.
--    public.account_deletion_log recoit UNE ligne AVANT chaque suppression :
--      - delete_my_account() (application iOS, canal 'ios') ;
--      - le service web account-deletion.service.ts, appele par l'action web
--        (canal 'web') et par POST /api/mobile/account-deletion (canal 'ios').
--    Cote service, la ligne est validee AVANT Stripe et les ecritures (echec
--    ferme : sans trace, rien n'est supprime) : un echec plus loin laisse une
--    ligne de TENTATIVE, et un nouvel essai en ajoute une. Dans
--    delete_my_account(), trace et suppression sont dans la meme transaction.
--    Colonnes : user_id, role ('owner' = fermeture du restaurant par son
--    proprietaire, 'staff' = suppression du compte entier), tenant_id (le
--    restaurant ferme, sinon NULL), channel, created_at.
--    AJOUT SEUL : aucun UPDATE, DELETE ni TRUNCATE (droits retires a tous les
--    roles d'API ET declencheurs qui refusent, meme pour le proprietaire de la
--    table). Lecture : la plateforme seulement (is_super_admin()). Pas de cle
--    etrangere vers auth.users ni tenants : la trace doit survivre au compte
--    et au restaurant qu'elle decrit.
--
-- 3. delete_my_account() ecrit la trace apres ses refus (compte plateforme,
--    proprietaire de groupe, seul proprietaire) et avant toute suppression.
--    Le reste du corps est inchange (relu en production le 2026-12-04,
--    identique a 20261128120000). Une garde refuse d'ecraser un corps modifie
--    entre-temps par une autre migration.
--
-- Idempotent : rejouable sans effet.
-- Retour arriere : supabase/retour-arriere/20261204170000_retour_audit_atfood_db.sql
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. Demandes de suppression (application Atfood), reprises a l'identique
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  user_id      uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email        text NOT NULL,
  restaurants  text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

-- Aucune politique, volontairement : seuls la fonction ci-dessous (security
-- definer) et le service_role lisent ou ecrivent.
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_account_deletion()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return 'not_authenticated';
  end if;
  insert into account_deletion_requests (user_id, email, restaurants)
  select v_uid,
         (select email from auth.users where id = v_uid),
         coalesce((select string_agg(t.name, ', ' order by t.name)
                   from admin_users au join tenants t on t.id = au.tenant_id
                   where au.user_id = v_uid), '')
  on conflict (user_id) do nothing;

  if found then
    insert into notifications (tenant_id, user_id, type, title, body, read)
    select op.tenant_id, op.user_id, 'info', 'Demande de suppression de compte',
           r.email || case when r.restaurants <> '' then ' (' || r.restaurants || ')' else '' end
             || '. A traiter sous 30 jours : table account_deletion_requests.',
           false
    from admin_users op, account_deletion_requests r
    where r.user_id = v_uid
      and (op.is_super_admin is true or op.role = 'super_admin')
      and op.is_active is true and op.tenant_id is not null;
  end if;
  return 'requested';
end;
$function$;

REVOKE ALL ON FUNCTION public.request_account_deletion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Trace des suppressions, en ajout seul
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_deletion_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL,
  role       text NOT NULL CHECK (role IN ('owner', 'staff')),
  tenant_id  uuid,
  channel    text NOT NULL CHECK (channel IN ('web', 'ios')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_log_user_id
  ON public.account_deletion_log (user_id);

ALTER TABLE public.account_deletion_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.account_deletion_log FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.account_deletion_log TO authenticated;
GRANT SELECT, INSERT ON public.account_deletion_log TO service_role;

DROP POLICY IF EXISTS "Plateforme lit la trace des suppressions" ON public.account_deletion_log;
CREATE POLICY "Plateforme lit la trace des suppressions" ON public.account_deletion_log
  FOR SELECT TO authenticated USING ((SELECT public.is_super_admin()));

CREATE OR REPLACE FUNCTION private.account_deletion_log_ajout_seul()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'account_deletion_log est en ajout seul (% refuse)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$function$;

REVOKE ALL ON FUNCTION private.account_deletion_log_ajout_seul() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS account_deletion_log_ajout_seul ON public.account_deletion_log;
CREATE TRIGGER account_deletion_log_ajout_seul
  BEFORE UPDATE OR DELETE ON public.account_deletion_log
  FOR EACH ROW EXECUTE FUNCTION private.account_deletion_log_ajout_seul();

DROP TRIGGER IF EXISTS account_deletion_log_sans_vidage ON public.account_deletion_log;
CREATE TRIGGER account_deletion_log_sans_vidage
  BEFORE TRUNCATE ON public.account_deletion_log
  FOR EACH STATEMENT EXECUTE FUNCTION private.account_deletion_log_ajout_seul();

COMMENT ON TABLE public.account_deletion_log IS
  'Trace des suppressions de compte (audit Q12), une ligne avant chaque suppression. Ajout seul, lecture plateforme.';

-- ---------------------------------------------------------------------------
-- 3. delete_my_account() ecrit la trace avant de supprimer
-- ---------------------------------------------------------------------------
DO $garde$
DECLARE
  v_src text;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_catalog.pg_proc AS p
   WHERE p.oid = to_regprocedure('public.delete_my_account()');
  -- Empreinte du corps de 20261128120000, relu identique en production.
  -- Un rejeu (corps deja trace) passe ; tout autre corps arrete la migration.
  IF md5(v_src) IS DISTINCT FROM 'e24cf2aac399b0591daae9d9b930cdf0'
     AND position('account_deletion_log' IN coalesce(v_src, '')) = 0 THEN
    RAISE EXCEPTION 'delete_my_account() a change depuis 20261128120000 : regenerer son corps avant d''appliquer.';
  END IF;
END
$garde$;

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

  -- Trace before anything is deleted (audit Q12). Same transaction: if the
  -- deletion rolls back, so does the trace.
  INSERT INTO account_deletion_log (user_id, role, tenant_id, channel)
  VALUES (v_uid, 'staff', NULL, 'ios');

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

-- Droits inchanges (CREATE OR REPLACE les conserve) : rappeles pour un rejeu
-- sur une base neuve.
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;


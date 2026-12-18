-- Alignement du depot sur la production (20261212090000).
--
-- Ce que ce fichier prouve, avec un temoin pour chaque refus :
--   vitrine : get_tenant_by_slug et get_tenant_public_by_id suivent
--             private.storefront_tenant_visible : un restaurant supprime ou
--             suspendu n'est plus trouve, un restaurant gele pour fin d'essai
--             depuis moins de 7 jours l'est (temoin : un restaurant actif est
--             trouve par les deux fonctions).
--   annonces : la politique RESTRICTIVE existe, pour anon et authenticated.
--   audit_log / invitations : les deux politiques visent authenticated seul.
--   anon : plus aucun droit sur 4 tables (temoin : authenticated garde
--             SELECT), plus EXECUTE sur 5 fonctions (temoin : authenticated
--             garde EXECUTE).
--   enforce_* : ni PUBLIC, ni anon, ni authenticated (temoin : service_role).
--   privileges par defaut : une table creee APRES par postgres ne donne rien a
--             anon (temoin : authenticated y recoit SELECT) ; une fonction
--             creee APRES n'est pas executable par PUBLIC (temoin :
--             service_role la recoit).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

-- ------------------------------------------------------------------ vitrine
insert into public.tenants (id, slug, name, is_active, phone, subscription_status, deleted_at, suspended_at, freeze_reason, trial_ends_at)
values
  ('f3000000-0000-0000-0000-00000000000a', 'derive-a', 'Derive A', true, '+22670000011', 'active', null, null, null, null),
  ('f3000000-0000-0000-0000-00000000000b', 'derive-b', 'Derive B', false, '+22670000012', 'active', now(), null, null, null),
  ('f3000000-0000-0000-0000-00000000000c', 'derive-c', 'Derive C', true, '+22670000013', 'active', null, now(), null, null),
  ('f3000000-0000-0000-0000-00000000000d', 'derive-d', 'Derive D', false, '+22670000014', 'frozen', null, null, 'trial_expired', now() - interval '3 days');

select is((select count(*)::int from public.get_tenant_by_slug('derive-a')), 1,
  'vitrine: restaurant actif trouve par slug (temoin)');
select is((select count(*)::int from public.get_tenant_public_by_id('f3000000-0000-0000-0000-00000000000a')), 1,
  'vitrine: restaurant actif trouve par id (temoin)');
select is((select count(*)::int from public.get_tenant_by_slug('derive-b')), 0,
  'vitrine: restaurant supprime introuvable par slug');
select is((select count(*)::int from public.get_tenant_by_slug('derive-c')), 0,
  'vitrine: restaurant suspendu introuvable par slug (is_active vrai pourtant)');
select is((select count(*)::int from public.get_tenant_public_by_id('f3000000-0000-0000-0000-00000000000c')), 0,
  'vitrine: restaurant suspendu introuvable par id');
select is((select count(*)::int from public.get_tenant_by_slug('derive-d')), 1,
  'vitrine: restaurant gele pour fin d essai depuis 3 jours encore trouve (is_active faux)');

-- ------------------------------------------------------------------ politiques
select is(
  (select permissive || ' ' || cmd || ' ' || array_to_string(array(select unnest(roles) order by 1), ',')
     from pg_policies
    where schemaname = 'public' and tablename = 'announcements'
      and policyname = 'Annonces: restaurant visible ou membre'),
  'RESTRICTIVE SELECT anon,authenticated',
  'annonces: politique restrictive en lecture pour anon et authenticated'
);
select is(
  (select roles::text from pg_policies
    where schemaname = 'public' and tablename = 'audit_log' and policyname = 'Admins can read audit logs'),
  '{authenticated}',
  'audit_log: politique de lecture limitee a authenticated'
);
select is(
  (select roles::text from pg_policies
    where schemaname = 'public' and tablename = 'invitations' and policyname = 'tenant_admins_can_view_invitations'),
  '{authenticated}',
  'invitations: politique de lecture limitee a authenticated'
);

-- ------------------------------------------------------------------ tables
select is(
  (select count(*)::int from unnest(array['admin_users', 'audit_log', 'orange_money_events', 'wave_events']) t
    where has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')),
  0,
  'anon: aucun droit sur admin_users, audit_log, orange_money_events, wave_events'
);
select is(
  (select count(*)::int from unnest(array['admin_users', 'audit_log', 'orange_money_events', 'wave_events']) t
    where has_table_privilege('authenticated', 'public.' || t, 'SELECT')),
  4,
  'authenticated garde SELECT sur ces 4 tables (temoin)'
);

-- ------------------------------------------------------------------ fonctions
select ok(not has_function_privilege('anon', 'public.get_my_inventory_tenant_ids()', 'EXECUTE'), 'anon: get_my_inventory_tenant_ids refuse');
select ok(not has_function_privilege('anon', 'public.is_tenant_owner(uuid)', 'EXECUTE'), 'anon: is_tenant_owner refuse');
select ok(not has_function_privilege('anon', 'public.mfa_satisfait()', 'EXECUTE'), 'anon: mfa_satisfait refuse');
select ok(not has_function_privilege('anon', 'public.tenant_permission_level(uuid,text)', 'EXECUTE'), 'anon: tenant_permission_level refuse');
select ok(not has_function_privilege('anon', 'public.tenants_avec_droit(text,text)', 'EXECUTE'), 'anon: tenants_avec_droit refuse');
select ok(has_function_privilege('authenticated', 'public.tenants_avec_droit(text,text)', 'EXECUTE'), 'authenticated garde tenants_avec_droit (temoin)');

select is(
  (select count(*)::int from pg_proc p
    where p.oid in ('public.enforce_kds_entitlement()'::regprocedure,
                    'public.enforce_recipes_entitlement()'::regprocedure,
                    'public.enforce_stock_movement_entitlement()'::regprocedure)
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
           or has_function_privilege('authenticated', p.oid, 'EXECUTE')
           or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  0,
  'enforce_*: ni PUBLIC, ni anon, ni authenticated'
);
select ok(has_function_privilege('service_role', 'public.enforce_kds_entitlement()', 'EXECUTE'),
  'enforce_kds_entitlement: service_role garde EXECUTE (temoin)');

-- ------------------------------------------------------------------ privileges par defaut
set local role postgres;
create table public.derive_20261212_temoin (id int);
create function public.derive_20261212_temoin_fn() returns int language sql as 'select 1';
reset role;

select ok(not has_table_privilege('anon', 'public.derive_20261212_temoin', 'SELECT'),
  'defaut: une table creee ensuite n est pas lisible par anon');
-- Depuis 20261214120000 (audit L1-B2), authenticated ne recoit plus rien par
-- defaut non plus : le temoin positif est service_role.
select ok(has_table_privilege('service_role', 'public.derive_20261212_temoin', 'SELECT'),
  'defaut: service_role y recoit SELECT (temoin)');
select ok(not has_function_privilege('anon', 'public.derive_20261212_temoin_fn()', 'EXECUTE'),
  'defaut: une fonction creee ensuite n est pas executable par anon');
select ok(
  not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
               where p.oid = 'public.derive_20261212_temoin_fn()'::regprocedure and a.grantee = 0),
  'defaut: ni par PUBLIC'
);
select ok(has_function_privilege('service_role', 'public.derive_20261212_temoin_fn()', 'EXECUTE'),
  'defaut: service_role la recoit (temoin)');

select * from finish();
rollback;

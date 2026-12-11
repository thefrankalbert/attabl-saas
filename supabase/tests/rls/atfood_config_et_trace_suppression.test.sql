-- Configuration mobile, demandes de suppression versionnees et trace des
-- suppressions (migrations 20261204170000 et 20261204170100, audit Atfood
-- points 1, 3 et 4).
--
-- Doit echouer si :
--   - anon ne lit plus mobile_app_config, ou si un role d'API peut l'ecrire ;
--   - account_deletion_log devient lisible hors plateforme, modifiable ou
--     effacable (meme par service_role ou par le proprietaire de la table) ;
--   - delete_my_account() supprime un compte sans ecrire la trace, ou en
--     ecrit une quand il refuse ;
--   - request_account_deletion() ou sa table s'ouvrent a anon.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

-- ------------------------------------------------- 1. mobile_app_config
select ok((select relrowsecurity from pg_class where oid = 'public.mobile_app_config'::regclass),
  'mobile_app_config: RLS active');

set local role anon;
select is((select min_version from public.mobile_app_config where platform = 'ios'), '1.0.0',
  'anon lit la version minimale iOS (ligne initiale 1.0.0)');
select throws_ok($$insert into public.mobile_app_config (platform, min_version) values ('ios', '9.9.9')$$,
  '42501', null, 'anon n ecrit pas la configuration');
reset role;

set local role authenticated;
select is((select count(*)::int from public.mobile_app_config), 1,
  'authenticated lit la configuration');
select throws_ok($$update public.mobile_app_config set min_version = '9.9.9'$$,
  '42501', null, 'authenticated ne modifie pas la configuration');
select throws_ok($$delete from public.mobile_app_config$$,
  '42501', null, 'authenticated ne supprime pas la configuration');
reset role;

select throws_ok($$insert into public.mobile_app_config (platform, min_version) values ('android', '1.0.0')$$,
  '23514', null, 'seule la plateforme ios est admise');

-- ------------------------------------------------- donnees de test
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('f9111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'trace-proprio@test.local', 'x', now(), now()),
  ('f9222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'trace-equipier@test.local', 'x', now(), now()),
  ('f9333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'trace-plateforme@test.local', 'x', now(), now());
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('f9000000-0000-4000-8000-00000000000a', 'trace-a', 'Trace A', true, 'pro', 'active'),
       ('f9000000-0000-4000-8000-00000000000c', 'trace-c', 'Trace Plateforme', true, 'pro', 'active');
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('f9000000-0000-4000-8000-00000000000a', 'f9111111-1111-4111-8111-111111111111',
        'trace-proprio@test.local', array['owner'], true),
       ('f9000000-0000-4000-8000-00000000000a', 'f9222222-2222-4222-8222-222222222222',
        'trace-equipier@test.local', array['manager'], true);
-- Une ligne de plateforme ne se cree que sous service_role (prevent_super_admin_elevation).
set local request.jwt.claim.role = 'service_role';
insert into public.admin_users (tenant_id, user_id, email, postes, is_active, is_super_admin)
values ('f9000000-0000-4000-8000-00000000000c', 'f9333333-3333-4333-8333-333333333333',
        'trace-plateforme@test.local', array['owner'], true, true);
set local request.jwt.claim.role = '';

-- ------------------------------------------------- 3. trace, ajout seul
set local role service_role;
select lives_ok($$insert into public.account_deletion_log (user_id, role, tenant_id, channel)
                  values ('f9111111-1111-4111-8111-111111111111', 'owner',
                          'f9000000-0000-4000-8000-00000000000a', 'web')$$,
  'service_role ecrit une ligne de trace (chemin web)');
select throws_ok($$update public.account_deletion_log set channel = 'ios'$$,
  '42501', null, 'service_role ne modifie pas la trace');
select throws_ok($$delete from public.account_deletion_log$$,
  '42501', null, 'service_role ne supprime pas la trace');
reset role;

-- Meme le proprietaire de la table (postgres) est arrete par les declencheurs.
select throws_ok($$update public.account_deletion_log set channel = 'ios'$$,
  '42501', null, 'le proprietaire de la table ne modifie pas la trace (declencheur)');
select throws_ok($$delete from public.account_deletion_log$$,
  '42501', null, 'le proprietaire de la table ne supprime pas la trace (declencheur)');
select throws_ok($$truncate public.account_deletion_log$$,
  '42501', null, 'la trace ne se vide pas (declencheur TRUNCATE)');

set local role anon;
select throws_ok($$select count(*) from public.account_deletion_log$$,
  '42501', null, 'anon ne lit pas la trace');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"f9111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal2"}';
select is((select count(*)::int from public.account_deletion_log), 0,
  'un proprietaire de restaurant ne lit pas la trace, meme la sienne');
select throws_ok($$insert into public.account_deletion_log (user_id, role, channel)
                  values ('f9111111-1111-4111-8111-111111111111', 'staff', 'ios')$$,
  '42501', null, 'authenticated n ecrit pas la trace lui-meme');

set local request.jwt.claims = '{"sub":"f9333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal2"}';
select is((select count(*)::int from public.account_deletion_log), 1,
  'temoin positif: la plateforme (aal2) lit la trace');
reset role;

-- ------------------------------------------------- 3. delete_my_account ecrit la trace
-- Appel par le proprietaire de la fonction : authenticated n'a plus le droit
-- d'execution (K7.13, 20261205100000) ; le corps lit toujours auth.uid().
set local request.jwt.claims = '{"sub":"f9111111-1111-4111-8111-111111111111","role":"authenticated"}';
select is(public.delete_my_account(), 'sole_owner:Trace A',
  'refus: le seul proprietaire ne supprime pas son compte');
set local request.jwt.claims = '{"sub":"f9222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is(public.delete_my_account(), 'deleted', 'l equipier supprime son compte');

select is((select count(*)::int from public.account_deletion_log
            where user_id = 'f9111111-1111-4111-8111-111111111111' and channel = 'ios'),
  0, 'un refus n ecrit aucune trace');
select results_eq(
  $$select role, tenant_id, channel from public.account_deletion_log
     where user_id = 'f9222222-2222-4222-8222-222222222222'$$,
  $$values ('staff'::text, null::uuid, 'ios'::text)$$,
  'la suppression a laisse une trace (staff, sans restaurant, canal ios)');
select is((select count(*)::int from auth.users where id = 'f9222222-2222-4222-8222-222222222222'),
  0, 'temoin: le compte est bien supprime, la trace lui survit');

-- ------------------------------------------------- 4. demandes de suppression versionnees
select ok(not has_table_privilege('anon', 'public.account_deletion_requests', 'select')
          and not has_table_privilege('authenticated', 'public.account_deletion_requests', 'select'),
  'account_deletion_requests: aucun droit de lecture pour anon et authenticated');
select ok(has_function_privilege('authenticated', 'public.request_account_deletion()', 'execute')
          and not has_function_privilege('anon', 'public.request_account_deletion()', 'execute')
          and (select prosecdef from pg_proc where oid = 'public.request_account_deletion()'::regprocedure),
  'request_account_deletion(): security definer, authenticated seulement');

select * from finish();
rollback;

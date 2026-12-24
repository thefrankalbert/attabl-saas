-- Plan de salle partage : seul un responsable de salle (settings.edit) deplace une
-- table, dans SON restaurant ; un serveur lit la disposition sans pouvoir la changer.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('b1111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'plan-gerant@test.local', 'x', now(), now()),
  ('b2222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'plan-serveur@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, trial_ends_at)
values
  ('b3333333-3333-4333-8333-333333333333', 'plan-salle-a', 'Plan Salle A', true, 'business', 'trial', now() + interval '10 days'),
  ('b4444444-4444-4444-8444-444444444444', 'plan-salle-b', 'Plan Salle B', true, 'business', 'trial', now() + interval '10 days');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values
  (gen_random_uuid(), 'b3333333-3333-4333-8333-333333333333',
   'b1111111-1111-4111-8111-111111111111', 'plan-gerant@test.local', array['manager'], true),
  (gen_random_uuid(), 'b3333333-3333-4333-8333-333333333333',
   'b2222222-2222-4222-8222-222222222222', 'plan-serveur@test.local', array['waiter'], true);

insert into public.venues (id, tenant_id, slug, name, is_active)
values
  ('b5555555-5555-4555-8555-555555555551', 'b3333333-3333-4333-8333-333333333333', 'plan-a', 'A', true),
  ('b5555555-5555-4555-8555-555555555552', 'b4444444-4444-4444-8444-444444444444', 'plan-b', 'B', true);
insert into public.zones (id, venue_id, tenant_id, name, prefix)
values
  ('b6666666-6666-4666-8666-666666666661', 'b5555555-5555-4555-8555-555555555551', 'b3333333-3333-4333-8333-333333333333', 'Salle', 'PA'),
  ('b6666666-6666-4666-8666-666666666662', 'b5555555-5555-4555-8555-555555555552', 'b4444444-4444-4444-8444-444444444444', 'Salle', 'PB');
insert into public.tables (id, zone_id, tenant_id, table_number, display_name)
values
  ('b7777777-7777-4777-8777-777777777771', 'b6666666-6666-4666-8666-666666666661', 'b3333333-3333-4333-8333-333333333333', 'PA-1', 'PA-1'),
  ('b7777777-7777-4777-8777-777777777772', 'b6666666-6666-4666-8666-666666666662', 'b4444444-4444-4444-8444-444444444444', 'PB-1', 'PB-1');

select throws_ok(
  $$update public.tables set plan_x = 40 where id = 'b7777777-7777-4777-8777-777777777771'$$,
  '23514', null, 'une position a moitie remplie est refusee');
select throws_ok(
  $$update public.tables set plan_x = 4001, plan_y = 0 where id = 'b7777777-7777-4777-8777-777777777771'$$,
  '23514', null, 'une position hors du plan est refusee');

set local role authenticated;
set local request.jwt.claims = '{"sub":"b1111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok(
  $$update public.tables set plan_x = 220, plan_y = 60 where id = 'b7777777-7777-4777-8777-777777777771'$$,
  'le gerant place une table');
update public.tables set plan_x = 220, plan_y = 60 where id = 'b7777777-7777-4777-8777-777777777772';

set local request.jwt.claims = '{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated"}';
select results_eq(
  $$select plan_x, plan_y from public.tables where id = 'b7777777-7777-4777-8777-777777777771'$$,
  $$values (220, 60)$$, 'le serveur lit la disposition du gerant');
update public.tables set plan_x = 0, plan_y = 0 where id = 'b7777777-7777-4777-8777-777777777771';

reset role;
select is((select plan_x from public.tables where id = 'b7777777-7777-4777-8777-777777777771'), 220,
  'le serveur n a pas deplace la table');
select is((select plan_x from public.tables where id = 'b7777777-7777-4777-8777-777777777772'), null,
  'la table d un autre restaurant n a pas bouge');
select ok(not has_table_privilege('anon', 'public.tables', 'UPDATE'), 'anon n ecrit pas les tables');
select lives_ok(
  $$update public.tables set plan_x = null, plan_y = null where id = 'b7777777-7777-4777-8777-777777777771'$$,
  'retour au placement automatique');

select * from finish();
rollback;

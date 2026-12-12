-- B116 (20261205190100) : declencheur prevent_super_admin_elevation.
--
-- Avant la correction : (1) le service_role n'etait reconnu que par l'ancien
-- reglage request.jwt.claim.role, pas par request.jwt.claims (PostgREST
-- recent) ; (2) un ex-super_admin desactive ou supprime gardait le pouvoir
-- d'octroyer le drapeau (lecture sans filtre is_active ni deleted_at).
-- Les ecritures sont faites en role postgres (le declencheur ne regarde que
-- les reglages de la requete et auth.uid(), comme sous une RPC SECURITY
-- DEFINER appelee par l'utilisateur).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('b1160000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b116-proprio@test.local', 'x', now(), now()),
  ('b1160000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b116-sa-actif@test.local', 'x', now(), now()),
  ('b1160000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b116-sa-inactif@test.local', 'x', now(), now()),
  ('b1160000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b116-sa-supprime@test.local', 'x', now(), now()),
  ('b1160000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b116-cible@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values
  ('b1160000-0000-4000-8000-00000000000a', 'b116-a', 'A', true, 'business', 'active'),
  ('b1160000-0000-4000-8000-00000000000b', 'b116-b', 'B', true, 'business', 'active'),
  ('b1160000-0000-4000-8000-00000000000c', 'b116-c', 'C', true, 'business', 'active'),
  ('b1160000-0000-4000-8000-00000000000d', 'b116-d', 'D', true, 'business', 'active');

-- Mise en place par l'ancien reglage (celui que le corps d'avant reconnait).
set local request.jwt.claim.role = 'service_role';
insert into public.admin_users (tenant_id, user_id, email, postes, is_active, is_super_admin, deleted_at)
values
  ('b1160000-0000-4000-8000-00000000000a', 'b1160000-0000-4000-8000-000000000001', 'b116-proprio@test.local', '{owner}', true, false, null),
  ('b1160000-0000-4000-8000-00000000000b', 'b1160000-0000-4000-8000-000000000002', 'b116-sa-actif@test.local', '{owner}', true, true, null),
  ('b1160000-0000-4000-8000-00000000000c', 'b1160000-0000-4000-8000-000000000003', 'b116-sa-inactif@test.local', '{owner}', false, true, null),
  ('b1160000-0000-4000-8000-00000000000d', 'b1160000-0000-4000-8000-000000000004', 'b116-sa-supprime@test.local', '{owner}', false, true, now()),
  ('b1160000-0000-4000-8000-00000000000a', 'b1160000-0000-4000-8000-000000000005', 'b116-cible@test.local', '{waiter}', true, false, null);
set local request.jwt.claim.role = '';

-- 1. Proprietaire ordinaire qui se donne le drapeau : 42501.
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$update public.admin_users set is_super_admin = true
     where user_id = 'b1160000-0000-4000-8000-000000000001'$$,
  '42501', null, 'proprietaire qui se donne is_super_admin : refuse 42501');

-- 2. Ex-super_admin DESACTIVE : refuse (avant B116 : accepte).
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$update public.admin_users set is_super_admin = true
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  '42501', null, 'ex-super_admin desactive (is_active = false) : octroi refuse');

-- 3. Ex-super_admin SUPPRIME : refuse (avant B116 : accepte).
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000004","role":"authenticated"}';
select throws_ok(
  $$update public.admin_users set is_super_admin = true
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  '42501', null, 'ex-super_admin supprime (deleted_at) : octroi refuse');

-- 4. Ex-super_admin desactive : retrait refuse aussi (chemin retrait).
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$update public.admin_users set is_super_admin = false
     where user_id = 'b1160000-0000-4000-8000-000000000002'$$,
  '42501', null, 'ex-super_admin desactive : retrait du drapeau d un autre refuse');

-- 5. Ex-super_admin supprime : INSERT d'une ligne super_admin refuse.
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000004","role":"authenticated"}';
select throws_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active, is_super_admin)
    values ('b1160000-0000-4000-8000-00000000000b', 'b1160000-0000-4000-8000-000000000005',
            'b116-cible@test.local', '{waiter}', true, true)$$,
  '42501', null, 'ex-super_admin supprime : creation d une ligne super_admin refusee');

-- 6. Temoin : super_admin ACTIF peut octroyer.
set local "request.jwt.claims" = '{"sub":"b1160000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$update public.admin_users set is_super_admin = true
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  'super_admin actif : octroi accepte (temoin positif)');

-- 7. Temoin : super_admin ACTIF peut retirer.
select lives_ok(
  $$update public.admin_users set is_super_admin = false
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  'super_admin actif : retrait accepte (temoin positif)');

-- 8. service_role reconnu par request.jwt.claims seul (avant B116 : refuse).
-- `not is_super_admin` : toujours un vrai changement, quel que soit l'etat
-- laisse par les assertions precedentes.
set local "request.jwt.claims" = '{"role":"service_role"}';
select lives_ok(
  $$update public.admin_users set is_super_admin = not is_super_admin
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  'service_role par request.jwt.claims (PostgREST recent) : accepte');

-- 9. Session sans jeton (migration psql en role postgres) : refus, comme avant.
-- Jeton vide '{}' (ni role ni sub) : le auth.uid() de bootstrap.sql ne lit pas
-- une chaine vide, contrairement a celui de Supabase ; '{}' donne le meme etat
-- au declencheur (pas de service_role, auth.uid() NULL).
set local "request.jwt.claims" = '{}';
select throws_ok(
  $$update public.admin_users set is_super_admin = false
     where user_id = 'b1160000-0000-4000-8000-000000000005'$$,
  '42501', null, 'session sans jeton : toucher au drapeau reste refuse (pas d elargissement)');

select * from finish();
rollback;

-- B75 (20261205190000) : le plafond de sieges d'equipe est garde EN BASE.
--
-- Avant la correction, rien en base ne bornait admin_users : le code comptait
-- puis inserait, et deux ajouts simultanes depassaient la formule d'une place.
-- Ce fichier prouve la garde en sequence (le 6e membre d'un Starter est refuse
-- meme quand l'appelant n'a pas compte). La preuve de la COURSE (deux sessions
-- paralleles) est faite hors pgTAP, voir le rapport B75.
-- Temoins : Business illimite ; proprietaire d'un restaurant neuf accepte ;
-- mise a jour sans prise de siege acceptee sur un restaurant deja plein ;
-- session sans jeton (migration psql) non bornee.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('b7500000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'b75-' || i || '@test.local', 'x', now(), now()
  from generate_series(1, 20) as i;

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values
  ('b7500000-0000-4000-8000-00000000000a', 'b75-starter', 'Starter', true, 'starter', 'active'),
  ('b7500000-0000-4000-8000-00000000000b', 'b75-business', 'Business', true, 'business', 'active'),
  ('b7500000-0000-4000-8000-00000000000c', 'b75-neuf', 'Neuf', true, 'starter', 'active');

-- Appels applicatifs : jeton service_role (format PostgREST recent).
set local "request.jwt.claims" = '{"role":"service_role"}';

-- Starter : 1 proprietaire + 5 serveurs = plein (maxStaff 5).
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
select 'b7500000-0000-4000-8000-00000000000a',
       ('b7500000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       'b75-' || i || '@test.local', case when i = 1 then '{owner}'::text[] else '{waiter}'::text[] end, true
  from generate_series(1, 6) as i;

select is((select count(*) from public.admin_users
            where tenant_id = 'b7500000-0000-4000-8000-00000000000a' and is_active)::int, 6,
  'Starter rempli jusqu a la limite : 1 proprietaire + 5 membres acceptes');

-- 1. Le 6e membre est refuse par la base (avant B75 : accepte).
select throws_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    values ('b7500000-0000-4000-8000-00000000000a', 'b7500000-0000-4000-8000-000000000007',
            'b75-7@test.local', '{waiter}', true)$$,
  '23514', null,
  'Starter plein : un 6e membre actif est refuse en base (B75)');

-- 2. Reactivation au-dela de la limite refusee.
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('b7500000-0000-4000-8000-00000000000a', 'b7500000-0000-4000-8000-000000000008',
        'b75-8@test.local', '{waiter}', false);
select throws_ok(
  $$update public.admin_users set is_active = true
     where user_id = 'b7500000-0000-4000-8000-000000000008'$$,
  '23514', null,
  'Starter plein : reactiver un membre inactif est refuse en base (B75)');

-- 3. Restauration (deleted_at efface) au-dela de la limite refusee.
update public.admin_users set deleted_at = now(), is_active = false
 where user_id = 'b7500000-0000-4000-8000-000000000006';
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('b7500000-0000-4000-8000-00000000000a', 'b7500000-0000-4000-8000-000000000009',
        'b75-9@test.local', '{waiter}', true);
select throws_ok(
  $$update public.admin_users set deleted_at = null, is_active = true
     where user_id = 'b7500000-0000-4000-8000-000000000006'$$,
  '23514', null,
  'Starter plein : restaurer un membre supprime est refuse en base (B75)');

-- 4. Temoin : une mise a jour qui ne prend pas de siege passe sur un restaurant plein.
select lives_ok(
  $$update public.admin_users set full_name = 'Renomme'
     where user_id = 'b7500000-0000-4000-8000-000000000002'$$,
  'Starter plein : renommer un membre actif reste permis (temoin)');

-- 5. Temoin : Business est illimite.
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('b7500000-0000-4000-8000-00000000000b', 'b7500000-0000-4000-8000-000000000010',
        'b75-10@test.local', '{owner}', true);
select lives_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    select 'b7500000-0000-4000-8000-00000000000b',
           ('b7500000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
           'b75-' || i || '@test.local', '{waiter}', true
      from generate_series(11, 17) as i$$,
  'Business : 7 membres en une instruction acceptes (illimite, temoin)');

-- 6. Temoin : le proprietaire d'un restaurant neuf (inscription) passe.
select lives_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    values ('b7500000-0000-4000-8000-00000000000c', 'b7500000-0000-4000-8000-000000000018',
            'b75-18@test.local', '{owner}', true)$$,
  'Restaurant neuf Starter : son proprietaire est cree (temoin inscription)');

-- 7. Plusieurs lignes en UNE instruction ne passent pas sous la limite.
select throws_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    select 'b7500000-0000-4000-8000-00000000000c',
           ('b7500000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
           'b75-' || i || '@test.local', '{waiter}', true
      from generate_series(11, 16) as i$$,
  '23514', null,
  'Starter : 6 membres en une seule instruction sont refuses (AFTER, compte des lignes soeurs)');

-- 8. Session sans jeton (migration psql en role postgres) : hors perimetre.
reset "request.jwt.claims";
select lives_ok(
  $$insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
    values ('b7500000-0000-4000-8000-00000000000a', 'b7500000-0000-4000-8000-000000000020',
            'b75-20@test.local', '{waiter}', true)$$,
  'Session sans jeton (migration) : non bornee, comportement documente');

select * from finish();
rollback;

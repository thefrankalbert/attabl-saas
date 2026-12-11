-- Supprimer un utilisateur depuis auth.users (tableau de bord Supabase).
--
-- POURQUOI CE TEST EXISTE. "Delete user" echouait en production pour 6 comptes
-- sur 8 : la garde garder_proprietaire refusait la cascade vers la ligne du
-- proprietaire d'un restaurant vivant, et trois cles etrangeres sans ON DELETE
-- (photo de plat, brouillon de photo, credits IA) bloquaient la suppression.
-- Migration 20261205220000_suppression_utilisateurs_auth.sql. Correction de
-- l audit (C1) : un proprietaire AVEC equipe (membres crees par lui, invitations
-- envoyees, caisse tenue) bloquait encore par des cles vers admin_users.
-- Depuis 20261205230000, le restaurant du proprietaire unique est ferme en
-- douceur (detail dans fermeture_restaurant_sans_proprietaire.test.sql).
--
-- TEMOINS NEGATIFS. La garde ne doit s'ouvrir QUE pour la cascade venant
-- d'auth.users : un DELETE direct de la ligne du proprietaire dans admin_users,
-- compte present, reste refuse (superutilisateur et service_role), et un compte
-- `authenticated` ne peut ni supprimer cette ligne ni toucher auth.users.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(21);

-- Restaurant A (vivant) : 1 proprietaire, 2 gerant, 3 serveur auteur d'une
-- photo de plat, d'un brouillon et d'une ecriture de credits IA. 2 et 3 sont
-- entres par 1 (created_by) ; 1 a envoye deux invitations (e-mail et lien) et
-- tenu une caisse ; 2 a envoye une invitation (temoin).
-- Restaurant B (vivant) : 4 proprietaire, qui tente de retirer celui de A.
-- 5 : futur employe qui tente d'accepter une invitation orpheline.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a9000000-0000-4000-8000-00000000010' || g)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'supprime' || g || '@test.local', 'x', now(), now()
from generate_series(1, 5) g;
insert into public.tenants (id, slug, name, is_active) values
  ('a9000000-0000-4000-8000-00000000000a', 'supprime-a', 'Supprime A', true),
  ('a9000000-0000-4000-8000-00000000000b', 'supprime-b', 'Supprime B', true);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('a9000000-0000-4000-8000-000000000201', 'a9000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-000000000101', 'supprime1@test.local', '{owner}', true),
  ('a9000000-0000-4000-8000-000000000202', 'a9000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-000000000102', 'supprime2@test.local', '{manager}', true),
  ('a9000000-0000-4000-8000-000000000203', 'a9000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-000000000103', 'supprime3@test.local', '{waiter}', true),
  ('a9000000-0000-4000-8000-000000000204', 'a9000000-0000-4000-8000-00000000000b', 'a9000000-0000-4000-8000-000000000104', 'supprime4@test.local', '{owner}', true);
update public.admin_users set created_by = 'a9000000-0000-4000-8000-000000000201'
 where id in ('a9000000-0000-4000-8000-000000000202', 'a9000000-0000-4000-8000-000000000203');
insert into public.invitations (id, tenant_id, canal, email, postes, invited_by, token_hash, expires_at) values
  ('a9000000-0000-4000-8000-000000000701', 'a9000000-0000-4000-8000-00000000000a', 'email', 'supprime5@test.local',
   '{waiter}', 'a9000000-0000-4000-8000-000000000201', 'a9-jeton-email', now() + interval '1 day'),
  ('a9000000-0000-4000-8000-000000000702', 'a9000000-0000-4000-8000-00000000000a', 'lien', null,
   '{waiter}', 'a9000000-0000-4000-8000-000000000201', 'a9-jeton-lien', now() + interval '1 day'),
  ('a9000000-0000-4000-8000-000000000703', 'a9000000-0000-4000-8000-00000000000a', 'email', 'autre@test.local',
   '{waiter}', 'a9000000-0000-4000-8000-000000000202', 'a9-jeton-gerant', now() + interval '1 day');
insert into public.cash_sessions (id, tenant_id, status, opened_by, opening_float, counted_by, counted_amount, closed_by, closed_at) values
  ('a9000000-0000-4000-8000-000000000801', 'a9000000-0000-4000-8000-00000000000a', 'closed',
   'a9000000-0000-4000-8000-000000000201', 10000, 'a9000000-0000-4000-8000-000000000201', 25000,
   'a9000000-0000-4000-8000-000000000201', now());
insert into public.categories (id, tenant_id, name) values
  ('a9000000-0000-4000-8000-000000000301', 'a9000000-0000-4000-8000-00000000000a', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price, image_uploaded_by) values
  ('a9000000-0000-4000-8000-000000000401', 'a9000000-0000-4000-8000-00000000000a',
   'a9000000-0000-4000-8000-000000000301', 'Poulet braise', 3500, 'a9000000-0000-4000-8000-000000000103');
insert into public.dish_photo_drafts (id, tenant_id, created_by, storage_path) values
  ('a9000000-0000-4000-8000-000000000501', 'a9000000-0000-4000-8000-00000000000a',
   'a9000000-0000-4000-8000-000000000103', 'a9/brouillon.jpg');
insert into public.ai_credits_ledger (id, tenant_id, user_id, delta, reason) values
  ('a9000000-0000-4000-8000-000000000601', 'a9000000-0000-4000-8000-00000000000a',
   'a9000000-0000-4000-8000-000000000103', -1, 'remove_bg');

-- ===========================================================================
-- 1. Temoins negatifs : la garde tient hors cascade de compte
-- ===========================================================================
select throws_ok(
  $$delete from public.admin_users where id = 'a9000000-0000-4000-8000-000000000201'$$,
  '42501', 'the owner of a live restaurant cannot be removed',
  'garde: DELETE direct de la ligne du proprietaire, compte present, refuse (superutilisateur)');
set local role service_role;
select throws_ok(
  $$delete from public.admin_users where id = 'a9000000-0000-4000-8000-000000000201'$$,
  '42501', 'the owner of a live restaurant cannot be removed',
  'garde: DELETE direct refuse aussi en service_role');
reset role;

-- Un compte connecte (proprietaire d'un autre restaurant) ne peut rien retirer.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a9000000-0000-4000-8000-000000000104","role":"authenticated"}';
select throws_ok(
  $$delete from public.admin_users where id = 'a9000000-0000-4000-8000-000000000201'$$,
  '42501', null,
  'authenticated: supprimer la ligne d un proprietaire est refuse');
select throws_ok(
  $$delete from auth.users where id = 'a9000000-0000-4000-8000-000000000101'$$,
  '42501', null,
  'authenticated: supprimer un compte dans auth.users est refuse');
-- Son propre compte non plus : la suppression de compte reste un geste de la plateforme.
set local request.jwt.claims = '{"sub":"a9000000-0000-4000-8000-000000000101","role":"authenticated"}';
select throws_ok(
  $$delete from auth.users where id = 'a9000000-0000-4000-8000-000000000101'$$,
  '42501', null,
  'authenticated: le proprietaire ne supprime pas lui-meme son compte dans auth.users');
reset role;
select is(
  (select count(*)::int from public.admin_users where id = 'a9000000-0000-4000-8000-000000000201')
  || '/' || (select count(*)::int from auth.users where id = 'a9000000-0000-4000-8000-000000000101'),
  '1/1', 'garde: apres les cinq tentatives, la ligne du proprietaire et son compte sont intacts');

-- ===========================================================================
-- 2. Suppression du compte du proprietaire d'un restaurant vivant, AVEC equipe
-- ===========================================================================
-- Temoin de depart : l'equipe, les invitations et la caisse pointent bien sa ligne.
select is(
  (select count(*)::int from public.admin_users where created_by = 'a9000000-0000-4000-8000-000000000201')
  || '/' || (select count(*)::int from public.invitations where invited_by = 'a9000000-0000-4000-8000-000000000201')
  || '/' || (select count(*)::int from public.cash_sessions where opened_by = 'a9000000-0000-4000-8000-000000000201'
               and counted_by = opened_by and closed_by = opened_by),
  '2/2/1', 'equipe: avant, 2 membres crees, 2 invitations envoyees et 1 caisse tenue par le proprietaire');
select lives_ok(
  $$delete from auth.users where id = 'a9000000-0000-4000-8000-000000000101'$$,
  'compte: supprimer depuis auth.users le proprietaire d un restaurant vivant reussit');
select is(
  (select count(*)::int from auth.users where id = 'a9000000-0000-4000-8000-000000000101')
  || '/' || (select count(*)::int from public.admin_users where user_id = 'a9000000-0000-4000-8000-000000000101')
  || '/' || (select count(*)::int from public.tenants where id = 'a9000000-0000-4000-8000-00000000000a'
               and deleted_at is not null and not is_active)
  || '/' || (select count(*)::int from public.admin_users where tenant_id = 'a9000000-0000-4000-8000-00000000000a'),
  '0/0/1/2', 'compte: le compte et sa ligne partent, le restaurant est ferme en douceur (20261205230000), ses 2 autres membres restent');
select is(
  (select count(*)::int from public.admin_users
    where id in ('a9000000-0000-4000-8000-000000000202', 'a9000000-0000-4000-8000-000000000203')
      and created_by is null),
  2, 'equipe: les membres qu il avait crees restent, created_by passe a NULL');
select is(
  (select count(*)::int from public.invitations
    where id in ('a9000000-0000-4000-8000-000000000701', 'a9000000-0000-4000-8000-000000000702')
      and invited_by is null and status = 'pending')
  || '/' || (select invited_by::text from public.invitations where id = 'a9000000-0000-4000-8000-000000000703'),
  '2/a9000000-0000-4000-8000-000000000202',
  'equipe: ses invitations restent avec invited_by NULL ; temoin : celle du gerant garde son invitant');
select is(
  (select count(*)::int from public.cash_sessions
    where id = 'a9000000-0000-4000-8000-000000000801' and opened_by is null and counted_by is null
      and closed_by is null and opening_float = 10000 and counted_amount = 25000),
  1, 'caisse: la session et ses montants restent, opened_by/counted_by/closed_by passent a NULL');

-- Une invitation dont l'invitant a ete efface ne fait entrer personne.
select is(
  public.accept_invitation_membership('a9000000-0000-4000-8000-000000000701',
    'a9000000-0000-4000-8000-000000000105', 'Awa') ->> 'error',
  'INVITER_NOT_ALLOWED', 'orpheline: l invitation e-mail sans invitant est refusee a l acceptation');
select is(
  public.accept_link_invitation('a9-jeton-lien', 'a9000000-0000-4000-8000-000000000105',
    'supprime5@test.local', 'Awa', null) ->> 'error',
  'INVITER_NOT_ALLOWED', 'orpheline: le lien sans invitant est refuse a l acceptation');
select is(
  (select count(*)::int from public.invitations
    where id in ('a9000000-0000-4000-8000-000000000701', 'a9000000-0000-4000-8000-000000000702')
      and status = 'cancelled')
  || '/' || (select count(*)::int from public.admin_users where user_id = 'a9000000-0000-4000-8000-000000000105'),
  '2/0', 'orpheline: les deux invitations sont annulees et aucun membre n est cree');

-- ===========================================================================
-- 3. Suppression de l'auteur d'une photo, d'un brouillon et de credits IA
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'a9000000-0000-4000-8000-000000000103'$$,
  'auteur: supprimer depuis auth.users l auteur d une photo de plat et d un brouillon reussit');
select is(
  (select count(*)::int from public.menu_items
    where id = 'a9000000-0000-4000-8000-000000000401' and image_uploaded_by is null),
  1, 'auteur: le plat reste, image_uploaded_by passe a NULL');
select is(
  (select count(*)::int from public.ai_credits_ledger
    where id = 'a9000000-0000-4000-8000-000000000601' and user_id is null),
  1, 'auteur: l ecriture de credits IA reste, user_id passe a NULL');
select is(
  (select count(*)::int from public.dish_photo_drafts where id = 'a9000000-0000-4000-8000-000000000501'),
  0, 'auteur: le brouillon sans auteur est supprime');

-- ===========================================================================
-- 4. Les contraintes gardent leur nom et leur nouvelle regle
-- ===========================================================================
select is(
  (select string_agg(conname::text || '=' || confdeltype::text, ',' order by conname)
     from pg_constraint
    where conname in ('menu_items_image_uploaded_by_fkey', 'ai_credits_ledger_user_id_fkey',
                      'dish_photo_drafts_created_by_fkey')),
  'ai_credits_ledger_user_id_fkey=n,dish_photo_drafts_created_by_fkey=c,menu_items_image_uploaded_by_fkey=n',
  'contraintes: memes noms, SET NULL (n) et CASCADE (c)');
select is(
  (select coalesce(string_agg(conname::text, ',' order by conname), '')
     from pg_constraint c
    where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.admin_users'::regclass)
      and c.confdeltype in ('a', 'r')),
  '', 'contraintes: plus aucune cle vers auth.users ni admin_users en NO ACTION ou RESTRICT');

select * from finish();
rollback;

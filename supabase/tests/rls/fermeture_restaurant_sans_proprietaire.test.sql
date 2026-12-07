-- Fermer le restaurant quand le compte de son dernier proprietaire est supprime.
--
-- POURQUOI CE TEST EXISTE. Supprimer depuis auth.users (tableau de bord
-- Supabase) le compte du proprietaire unique d'un restaurant vivant laissait le
-- restaurant ouvert sans proprietaire. Decision du proprietaire (2026-12-07) :
-- le restaurant est ferme par une suppression DOUCE, comme "Supprimer" dans la
-- console plateforme (platform-admin.service.ts, softDeleteTenant), journalisee
-- dans platform_audit_log avec un acteur NULL. Migration
-- 20261205230000_fermeture_restaurant_sans_proprietaire.sql.
--
-- TEMOINS. Supprimer un EMPLOYE ne ferme rien ; un restaurant qui garde un
-- autre proprietaire vivant reste ouvert ; un DELETE direct de la ligne du
-- proprietaire, compte present, reste refuse ; un restaurant deja supprime
-- n'est pas touche ; delete_my_account refuse toujours le proprietaire unique
-- et ne ferme rien.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(20);

-- L'index unique admin_users_un_proprietaire interdit aujourd'hui deux
-- proprietaires vivants dans un meme restaurant. La garde verifie quand meme
-- qu'il n'en reste aucun autre : pour prouver cette branche (temoin 2), l'index
-- est retire DANS cette transaction, annulee a la fin (rollback).
drop index public.admin_users_un_proprietaire;

-- F (vivant) : 1 proprietaire unique, 2 serveur.
-- G (vivant) : 3 et 4 coproprietaires.
-- H (deja supprime par la console le 2026-01-01) : 5 proprietaire.
-- I (vivant) : 6, ancien proprietaire dont la ligne est deja retiree (deleted_at).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('c8100000-0000-4000-8000-00000000010' || g)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fermeture' || g || '@test.local', 'x', now(), now()
from generate_series(1, 6) g;
insert into public.tenants (id, slug, name, is_active, deleted_at) values
  ('c8100000-0000-4000-8000-00000000000a', 'fermeture-f', 'Fermeture F', true, null),
  ('c8100000-0000-4000-8000-00000000000b', 'fermeture-g', 'Fermeture G', true, null),
  ('c8100000-0000-4000-8000-00000000000c', 'fermeture-h', 'Fermeture H', false, '2026-01-01T00:00:00Z'),
  ('c8100000-0000-4000-8000-00000000000d', 'fermeture-i', 'Fermeture I', true, null);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('c8100000-0000-4000-8000-000000000201', 'c8100000-0000-4000-8000-00000000000a', 'c8100000-0000-4000-8000-000000000101', 'fermeture1@test.local', '{owner}', true),
  ('c8100000-0000-4000-8000-000000000202', 'c8100000-0000-4000-8000-00000000000a', 'c8100000-0000-4000-8000-000000000102', 'fermeture2@test.local', '{waiter}', true),
  ('c8100000-0000-4000-8000-000000000203', 'c8100000-0000-4000-8000-00000000000b', 'c8100000-0000-4000-8000-000000000103', 'fermeture3@test.local', '{owner}', true),
  ('c8100000-0000-4000-8000-000000000204', 'c8100000-0000-4000-8000-00000000000b', 'c8100000-0000-4000-8000-000000000104', 'fermeture4@test.local', '{owner}', true),
  ('c8100000-0000-4000-8000-000000000205', 'c8100000-0000-4000-8000-00000000000c', 'c8100000-0000-4000-8000-000000000105', 'fermeture5@test.local', '{owner}', true);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active, deleted_at) values
  ('c8100000-0000-4000-8000-000000000206', 'c8100000-0000-4000-8000-00000000000d', 'c8100000-0000-4000-8000-000000000106', 'fermeture6@test.local', '{owner}', false, '2026-01-01T00:00:00Z');

-- ===========================================================================
-- 1. Temoin : un DELETE direct de la ligne du proprietaire, compte present
-- ===========================================================================
select throws_ok(
  $$delete from public.admin_users where id = 'c8100000-0000-4000-8000-000000000201'$$,
  '42501', 'the owner of a live restaurant cannot be removed',
  'garde: DELETE direct du proprietaire unique, compte present, refuse (superutilisateur)');
set local role service_role;
select throws_ok(
  $$delete from public.admin_users where id = 'c8100000-0000-4000-8000-000000000201'$$,
  '42501', 'the owner of a live restaurant cannot be removed',
  'garde: DELETE direct refuse aussi en service_role');
reset role;

-- ===========================================================================
-- 2. Temoin : delete_my_account refuse le proprietaire unique, ne ferme rien
-- ===========================================================================
-- (EXECUTE retire a authenticated ; appele ici en superutilisateur avec le
-- jeton du proprietaire, pour fixer sa logique propre.)
set local request.jwt.claims = '{"sub":"c8100000-0000-4000-8000-000000000101","role":"authenticated"}';
select is(public.delete_my_account(), 'sole_owner:Fermeture F',
  'delete_my_account: le proprietaire unique d un restaurant vivant est refuse');
-- Coproprietaire : la fonction retire sa ligne AVANT le compte, compte present,
-- donc la garde refuse et tout est annule : jamais de fermeture par ce chemin.
set local request.jwt.claims = '{"sub":"c8100000-0000-4000-8000-000000000103","role":"authenticated"}';
select throws_ok($$select public.delete_my_account()$$, '42501', null,
  'delete_my_account: un coproprietaire de restaurant vivant est refuse par la garde');
reset request.jwt.claims;
select is(
  (select count(*)::int from public.tenants
    where id in ('c8100000-0000-4000-8000-00000000000a', 'c8100000-0000-4000-8000-00000000000b')
      and deleted_at is null and is_active)
  || '/' || (select count(*)::int from auth.users
              where id in ('c8100000-0000-4000-8000-000000000101', 'c8100000-0000-4000-8000-000000000103'))
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id in ('c8100000-0000-4000-8000-00000000000a', 'c8100000-0000-4000-8000-00000000000b')),
  '2/2/0', 'delete_my_account: F et G restent ouverts, les comptes restent, aucun journal');

-- ===========================================================================
-- 3. Temoin negatif 1 : supprimer un EMPLOYE ne ferme rien
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000102'$$,
  'employe: supprimer depuis auth.users le compte du serveur reussit');
select is(
  (select count(*)::int from public.tenants
    where id = 'c8100000-0000-4000-8000-00000000000a' and deleted_at is null and is_active)
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id = 'c8100000-0000-4000-8000-00000000000a'),
  '1/0', 'employe: le restaurant F reste ouvert, aucun journal');

-- ===========================================================================
-- 4. Temoin negatif 2 : un autre proprietaire vivant reste, G reste ouvert
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000103'$$,
  'coproprietaire: supprimer depuis auth.users un des deux proprietaires reussit');
select is(
  (select count(*)::int from public.tenants
    where id = 'c8100000-0000-4000-8000-00000000000b' and deleted_at is null and is_active)
  || '/' || (select count(*)::int from public.admin_users
              where tenant_id = 'c8100000-0000-4000-8000-00000000000b')
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id = 'c8100000-0000-4000-8000-00000000000b'),
  '1/1/0', 'coproprietaire: G reste ouvert avec son autre proprietaire, aucun journal');

-- ===========================================================================
-- 5. Le proprietaire unique part : F est ferme comme par la console
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000101'$$,
  'unique: supprimer depuis auth.users le proprietaire unique d un restaurant vivant reussit');
select is(
  (select (deleted_at is not null)::text || '/' || coalesce(deleted_by::text, 'null') || '/'
          || is_active::text || '/' || subscription_status
     from public.tenants where id = 'c8100000-0000-4000-8000-00000000000a'),
  'true/null/false/trial',
  'unique: F est supprime en douceur (deleted_at pose, deleted_by NULL, inactif, abonnement inchange)');
select is(
  (select count(*)::int from public.tenants where id = 'c8100000-0000-4000-8000-00000000000a'),
  1, 'unique: la ligne du restaurant F existe toujours (pas de suppression definitive)');
select is(
  (select count(*)::int || '/' || min(action) || '/' || min(target_type) || '/' || min(target_id::text)
          || '/' || min(target_label) || '/' || min(reason) || '/'
          || count(*) filter (where actor_user_id is null and actor_email is null)::int || '/'
          || min(metadata ->> 'acteur')
     from public.platform_audit_log
    where tenant_id = 'c8100000-0000-4000-8000-00000000000a'),
  '1/soft_delete_tenant/tenant/c8100000-0000-4000-8000-00000000000a/Fermeture F (fermeture-f)/'
  || 'suppression du compte proprietaire/1/systeme',
  'journal: une ligne soft_delete_tenant comme la console, acteur NULL, raison et acteur systeme');

-- Restaurable : le geste de restauration de la console (deleted_at NULL,
-- is_active true sur un abonnement utilisable) passe.
select lives_ok(
  $$update public.tenants set deleted_at = null, deleted_by = null, is_active = true
     where id = 'c8100000-0000-4000-8000-00000000000a'$$,
  'restauration: F se restaure comme depuis la console');
update public.tenants set deleted_at = now(), is_active = false
 where id = 'c8100000-0000-4000-8000-00000000000a';

-- ===========================================================================
-- 6. Le second proprietaire de G part a son tour : G est ferme
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000104'$$,
  'dernier: supprimer le dernier proprietaire restant de G reussit');
select is(
  (select count(*)::int from public.tenants
    where id = 'c8100000-0000-4000-8000-00000000000b' and deleted_at is not null and not is_active)
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id = 'c8100000-0000-4000-8000-00000000000b' and action = 'soft_delete_tenant'),
  '1/1', 'dernier: G est ferme et journalise une fois');

-- ===========================================================================
-- 7. Temoin : un restaurant deja supprime n'est pas touche
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000105'$$,
  'deja ferme: supprimer le proprietaire d un restaurant deja supprime reussit');
select is(
  (select (deleted_at = '2026-01-01T00:00:00Z')::text from public.tenants where id = 'c8100000-0000-4000-8000-00000000000c')
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id = 'c8100000-0000-4000-8000-00000000000c'),
  'true/0', 'deja ferme: H garde sa date de suppression, aucun journal');

-- ===========================================================================
-- 8. Temoin : une ligne proprietaire DEJA retiree (deleted_at) ne ferme rien
-- ===========================================================================
select lives_ok(
  $$delete from auth.users where id = 'c8100000-0000-4000-8000-000000000106'$$,
  'ligne retiree: supprimer le compte d un ancien proprietaire deja retire reussit');
select is(
  (select count(*)::int from public.tenants
    where id = 'c8100000-0000-4000-8000-00000000000d' and deleted_at is null and is_active)
  || '/' || (select count(*)::int from public.platform_audit_log
              where tenant_id = 'c8100000-0000-4000-8000-00000000000d'),
  '1/0', 'ligne retiree: le restaurant I reste ouvert, aucun journal');

select * from finish();
rollback;

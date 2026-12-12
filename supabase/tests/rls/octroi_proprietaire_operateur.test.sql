-- Redonner un proprietaire a un restaurant qui n'en a plus (decision du
-- proprietaire du 2026-12-11, pre-vol MIG5), et pre-vol sans `__platform`.
--
-- POURQUOI CE TEST EXISTE.
--   1. 20261205235000_octroi_proprietaire_par_operateur.sql ouvre UNE porte
--      dans garder_proprietaire : l'octroi du poste owner par un operateur
--      (session sans jeton d'API) qui nomme la ligne. Chaque condition de la
--      porte a ici son temoin negatif ; le retrait reste refuse.
--   2. supabase/migrations-differees/proprietaire-demo-atfood.sql (lance par
--      scripts/roles-jour-j.sh proprietaire-demo) refuse tout etat de depart
--      different de celui mesure en production, et donne {owner} sinon.
--   3. Le controle 9 du pre-vol MIG5 ignore `__platform`, et lui seul. La
--      requete est LUE dans supabase/migrations-differees/preflight-mig5.sql
--      (pas recopiee) : modifier le fichier change ce que ce test mesure.
--
-- Les temoins negatifs de l'operation suivent le patron de
-- roles_lot4_mig5.test.sql : SAVEPOINT, inclusion, `\gset` qui n'aboutit que
-- si l'inclusion a reussi. Les messages "ERROR: proprietaire-demo refuse" et
-- "current transaction is aborted" dans la sortie sont donc ATTENDUS.
--
-- Execution: scripts/run-pgtap.sh (depuis la racine du depot : la requete du
-- pre-vol est lue par un chemin relatif a la racine).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

-- Un essai annule par ROLLBACK TO SAVEPOINT annulerait aussi le compteur de
-- pgTAP : le resultat est donc lu dans une variable psql, puis compare apres.
create function pg_temp.essai(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'passe';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end
$f$;

-- Demo : 9c910202, ancien administrateur (role 'admin' -> postes {manager}).
-- Autre : un restaurant vivant avec son proprietaire (temoin de retrait).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('9c910202-be7e-456f-a486-c3a3391f27a8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo@octroi.test', 'x', now(), now()),
  ('e1000000-0000-4000-8000-000000000102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'autre@octroi.test', 'x', now(), now()),
  ('e1000000-0000-4000-8000-000000000103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'intrus@octroi.test', 'x', now(), now());
insert into public.tenants (id, slug, name, is_active) values
  ('e1000000-0000-4000-8000-00000000000a', 'atfood-demo-apple', 'Demo Apple', true),
  ('e1000000-0000-4000-8000-00000000000b', 'octroi-autre', 'Autre', true);
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.admin_users (id, tenant_id, user_id, email, role, is_active) values
  ('9c910202-be7e-456f-a486-c3a3391f27a8', 'e1000000-0000-4000-8000-00000000000a',
   '9c910202-be7e-456f-a486-c3a3391f27a8', 'demo@octroi.test', 'admin', true);
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('e1000000-0000-4000-8000-000000000202', 'e1000000-0000-4000-8000-00000000000b',
   'e1000000-0000-4000-8000-000000000102', 'autre@octroi.test', '{owner}', true);
select set_config('request.jwt.claim.role', '', true);

select is((select postes::text || ' ' || role from public.admin_users where id = '9c910202-be7e-456f-a486-c3a3391f27a8'),
  '{manager} admin', 'depart : la demo porte {manager}, role admin, comme en production');

-- ===========================================================================
-- 1. La porte de garder_proprietaire : chaque condition a son temoin
-- ===========================================================================
select throws_ok(
  $$update public.admin_users set postes = '{owner}' where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : sans reglage nommant la ligne, l octroi reste refuse (superutilisateur)');

select set_config('attabl.octroi_proprietaire', 'e1000000-0000-4000-8000-000000000202', true);
select throws_ok(
  $$update public.admin_users set postes = '{owner}' where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : un reglage qui nomme une AUTRE ligne ne vaut pas');

-- Le temoin request.jwt.claims est a la FIN du fichier : une fois posee, la
-- variable vaut '' (et non NULL) meme apres retour au SAVEPOINT, et l'auth.uid()
-- du banc la lit en JSON.
select set_config('attabl.octroi_proprietaire', '9c910202-be7e-456f-a486-c3a3391f27a8', true);
savepoint jeton_ancien;
select set_config('request.jwt.claim.role', 'service_role', true);
select throws_ok(
  $$update public.admin_users set postes = '{owner}' where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : avec l ancien jeton (request.jwt.claim.role), refuse');
rollback to savepoint jeton_ancien;

select throws_ok(
  $$update public.admin_users set postes = '{owner}', is_active = false where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : une ligne desactivee dans le meme geste est refusee');
select throws_ok(
  $$update public.admin_users set postes = '{owner}', tenant_id = 'e1000000-0000-4000-8000-00000000000b' where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : un octroi qui deplace la ligne vers un autre restaurant est refuse');

savepoint porte_ferme;
update public.tenants set deleted_at = now(), is_active = false where id = 'e1000000-0000-4000-8000-00000000000a';
select pg_temp.essai($$update public.admin_users set postes = '{owner}' where id = '9c910202-be7e-456f-a486-c3a3391f27a8'$$) as essai_ferme \gset
rollback to savepoint porte_ferme;
select is(:'essai_ferme'::text, '42501 the owner poste cannot be granted or removed',
  'porte : restaurant supprime, refuse');

-- Retrait : refuse a tous, meme avec un reglage qui nomme la ligne.
select set_config('attabl.octroi_proprietaire', 'e1000000-0000-4000-8000-000000000202', true);
select throws_ok(
  $$update public.admin_users set postes = '{manager}' where id = 'e1000000-0000-4000-8000-000000000202'$$,
  '42501', 'the owner poste cannot be granted or removed',
  'porte : le RETRAIT du poste owner reste refuse, reglage pose ou non');
select set_config('attabl.octroi_proprietaire', '', true);

select is((select postes::text from public.admin_users where id = '9c910202-be7e-456f-a486-c3a3391f27a8'),
  '{manager}', 'porte : apres les refus, la demo porte toujours {manager}');

-- ===========================================================================
-- 2. L'operation : refus si l'etat de depart differe, octroi sinon
-- ===========================================================================
\set etat_postes refuse
savepoint op_postes;
update public.admin_users set postes = '{manager,cashier}' where id = '9c910202-be7e-456f-a486-c3a3391f27a8';
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_postes \gset
rollback to savepoint op_postes;
select is(:'etat_postes'::text, 'refuse'::text, 'operation : postes differents de {manager} -> refus');

\set etat_proprio refuse
savepoint op_proprio;
insert into public.admin_users (tenant_id, user_id, email, postes, is_active) values
  ('e1000000-0000-4000-8000-00000000000a', 'e1000000-0000-4000-8000-000000000103', 'intrus@octroi.test', '{owner}', true);
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_proprio \gset
rollback to savepoint op_proprio;
select is(:'etat_proprio'::text, 'refuse'::text, 'operation : un proprietaire vivant existe deja -> refus');

\set etat_inactif refuse
savepoint op_inactif;
update public.admin_users set is_active = false where id = '9c910202-be7e-456f-a486-c3a3391f27a8';
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_inactif \gset
rollback to savepoint op_inactif;
select is(:'etat_inactif'::text, 'refuse'::text, 'operation : ligne inactive -> refus');

\set etat_slug refuse
savepoint op_slug;
update public.tenants set slug = 'atfood-demo-autre' where id = 'e1000000-0000-4000-8000-00000000000a';
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_slug \gset
rollback to savepoint op_slug;
select is(:'etat_slug'::text, 'refuse'::text, 'operation : restaurant qui n est pas atfood-demo-apple -> refus');

-- Temoin positif.
\set etat_ok refuse
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_ok \gset
select is(:'etat_ok'::text, 'applique'::text, 'operation : etat de depart exact -> applique');
select is((select postes::text || ' ' || role from public.admin_users where id = '9c910202-be7e-456f-a486-c3a3391f27a8'),
  '{owner} owner', 'operation : postes {owner}, role recalcule owner par le declencheur');
select is((select count(*)::int from public.admin_users
            where tenant_id = 'e1000000-0000-4000-8000-00000000000a' and 'owner' = any (postes)
              and is_active and deleted_at is null), 1,
  'operation : la demo a exactement un proprietaire actif');
select ok((select is_active and deleted_at is null and is_super_admin is not true
             from public.admin_users where id = '9c910202-be7e-456f-a486-c3a3391f27a8'),
  'operation : ligne toujours active, vivante, sans drapeau de plateforme (rien supprime)');
select is(coalesce(current_setting('attabl.octroi_proprietaire', true), ''), '',
  'operation : le reglage d octroi est remis a vide apres usage');
select is((select count(*)::int from public.admin_users
            where role not in ('super_admin', 'admin') and role is distinct from private.role_depuis_postes(postes)), 0,
  'pre-vol controle 7 : projection role <-> postes toujours exacte');

\set etat_rejoue refuse
savepoint op_rejoue;
\ir ../../migrations-differees/proprietaire-demo-atfood.sql
select 'applique' as etat_rejoue \gset
rollback to savepoint op_rejoue;
select is(:'etat_rejoue'::text, 'refuse'::text, 'operation : rejouee une seconde fois -> refus explicite');

-- ===========================================================================
-- 3. Pre-vol MIG5, controle 9 : `__platform` ignore, et lui seul
-- ===========================================================================
-- Chemin depuis la racine du depot (git), pas depuis le dossier courant.
\set q9 `sed -n '/^-- 9\./,/;$/p' "$(git rev-parse --show-toplevel)/supabase/migrations-differees/preflight-mig5.sql" | grep -v '^--' | tr -d ';'`
-- __platform est d'abord retire (transaction annulee a la fin) : la mesure de
-- reference se prend SANS lui, et l'insertion ci-dessous l'ajoute vraiment.
-- Sinon, s'il existait deja, le temoin positif ne prouverait rien.
delete from public.tenants where slug = '__platform';
create temp table c9_avant on commit drop as
  select c.valeur::int as n from (:q9) as c(nom, valeur, attendu);
insert into public.tenants (slug, name, subscription_plan, subscription_status, is_active, onboarding_completed)
values ('__platform', 'Platform', 'enterprise', 'frozen', false, false);
select is((select c.valeur::int from (:q9) as c(nom, valeur, attendu)), (select n from c9_avant),
  'pre-vol controle 9 (temoin positif) : __platform sans proprietaire n est pas compte');
insert into public.tenants (id, slug, name, is_active) values
  ('e1000000-0000-4000-8000-00000000000c', 'octroi-sans-proprio', 'Sans proprio', true);
select is((select c.valeur::int from (:q9) as c(nom, valeur, attendu)), (select n from c9_avant) + 1,
  'pre-vol controle 9 (temoin negatif) : un autre restaurant vivant sans proprietaire est compte');
select ok((select c.valeur <> split_part(c.attendu, ' ', 1) from (:q9) as c(nom, valeur, attendu)),
  'pre-vol controle 9 (temoin negatif) : l ecart reste donc refuse par le script');

-- Temoin request.jwt.claims (jeton d'API moderne), sur une ligne encore {manager}.
savepoint jeton_claims;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('e1000000-0000-4000-8000-000000000104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gerant@octroi.test', 'x', now(), now());
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
  ('e1000000-0000-4000-8000-000000000204', 'e1000000-0000-4000-8000-00000000000c',
   'e1000000-0000-4000-8000-000000000104', 'gerant@octroi.test', '{manager}', true);
select set_config('attabl.octroi_proprietaire', 'e1000000-0000-4000-8000-000000000204', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.essai($$update public.admin_users set postes = '{owner}' where id = 'e1000000-0000-4000-8000-000000000204'$$) as essai_claims \gset
rollback to savepoint jeton_claims;
select is(:'essai_claims'::text, '42501 the owner poste cannot be granted or removed',
  'porte : avec un jeton d API (service_role, request.jwt.claims), refuse');

select * from finish();
rollback;

-- Audit securite du 2026-12-04 : constats S2, S4, S5, S6, S7 et V3 (qr-designs).
-- Migrations 20261204170000 a 20261204171400.
--
-- Chaque refus a son temoin positif. Sans les migrations, les assertions
-- marquees "(avant: ...)" echouent.
--
-- Execution: scripts/run-pgtap.sh --local (ou --db-url)

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(37);

-- ---------------------------------------------------------------------------
-- Donnees : restaurant A (proprietaire, serveur, gerant desactive, gerant
-- retire), restaurant B (son proprietaire).
-- ---------------------------------------------------------------------------
insert into public.tenants (id, slug, name, is_active, currency, subscription_status) values
  ('5ec00000-0000-4000-8000-00000000000a', 'sec-a', 'Sec A', true, 'XOF', 'active'),
  ('5ec00000-0000-4000-8000-00000000000b', 'sec-b', 'Sec B', true, 'XOF', 'active');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('5ec00000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', e, 'x', now(), now()
from (values (1, 'patron@sec.test'), (2, 'serveur@sec.test'), (3, 'desactive@sec.test'),
             (4, 'retire@sec.test'), (5, 'patron-b@sec.test')) v(n, e);

insert into public.admin_users (id, user_id, tenant_id, email, role, is_active, deleted_at) values
  ('5ec00000-0000-4000-8000-000000000201', '5ec00000-0000-4000-8000-000000000101', '5ec00000-0000-4000-8000-00000000000a', 'patron@sec.test', 'owner', true, null),
  ('5ec00000-0000-4000-8000-000000000202', '5ec00000-0000-4000-8000-000000000102', '5ec00000-0000-4000-8000-00000000000a', 'serveur@sec.test', 'waiter', true, null),
  ('5ec00000-0000-4000-8000-000000000203', '5ec00000-0000-4000-8000-000000000103', '5ec00000-0000-4000-8000-00000000000a', 'desactive@sec.test', 'manager', false, null),
  ('5ec00000-0000-4000-8000-000000000204', '5ec00000-0000-4000-8000-000000000104', '5ec00000-0000-4000-8000-00000000000a', 'retire@sec.test', 'manager', true, now()),
  ('5ec00000-0000-4000-8000-000000000205', '5ec00000-0000-4000-8000-000000000105', '5ec00000-0000-4000-8000-00000000000b', 'patron-b@sec.test', 'owner', true, null);

insert into public.user_sessions (user_id, tenant_id, ip_address, user_agent) values
  ('5ec00000-0000-4000-8000-000000000201', '5ec00000-0000-4000-8000-00000000000a', '10.0.0.1', 'patron'),
  ('5ec00000-0000-4000-8000-000000000202', '5ec00000-0000-4000-8000-00000000000a', '10.0.0.2', 'serveur');

insert into public.onboarding_progress (tenant_id, step, draft) values
  ('5ec00000-0000-4000-8000-00000000000a', 2, '{"nom": "Sec A"}');

-- ===========================================================================
-- S2 : reglage "Envoyer directement en cuisine les commandes a emporter"
-- ===========================================================================
select is((select takeaway_orders_direct_to_kitchen from public.tenants
            where id = '5ec00000-0000-4000-8000-00000000000a'), false,
  'S2: un restaurant nait avec les commandes a emporter A VALIDER (defaut false)');
select ok(not has_column_privilege('anon', 'public.tenants', 'takeaway_orders_direct_to_kitchen', 'SELECT'),
  'S2: la vitrine anonyme ne lit pas ce reglage');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000101","role":"authenticated"}';
select lives_ok(
  $$update public.tenants set takeaway_orders_direct_to_kitchen = true where id = '5ec00000-0000-4000-8000-00000000000a'$$,
  'S2 temoin: le proprietaire (settings.edit) active le reglage');
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok(
  $$update public.tenants set takeaway_orders_direct_to_kitchen = false where id = '5ec00000-0000-4000-8000-00000000000a'$$,
  'S2: un serveur tente de le desactiver (RLS: aucune ligne modifiee)');
reset role;
select is((select takeaway_orders_direct_to_kitchen from public.tenants
            where id = '5ec00000-0000-4000-8000-00000000000a'), true,
  'S2: le serveur n a rien change (effet)');

-- ===========================================================================
-- S4 : chacun ne lit que SES sessions
-- ===========================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000102","role":"authenticated"}';
select is((select count(*)::int from public.user_sessions), 1,
  'S4: le serveur ne lit que sa propre session (avant: celles de toute l equipe)');
select is((select count(*)::int from public.user_sessions where ip_address = '10.0.0.1'), 0,
  'S4: le serveur ne lit pas l adresse IP du proprietaire (avant: 1)');
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000101","role":"authenticated"}';
select is((select count(*)::int from public.user_sessions), 1,
  'S4: le proprietaire non plus ne lit que la sienne (l application ne lit jamais cette table)');
select is((select string_agg(user_agent, ',') from public.user_sessions), 'patron',
  'S4 temoin: le proprietaire lit bien SA session');
reset role;

-- ===========================================================================
-- S5 : onboarding_progress = membre vivant avec settings.edit
-- ===========================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000101","role":"authenticated"}';
select is((select step from public.onboarding_progress where tenant_id = '5ec00000-0000-4000-8000-00000000000a'), 2,
  'S5 temoin: le proprietaire lit le brouillon d installation');
select lives_ok(
  $$update public.onboarding_progress set step = 3 where tenant_id = '5ec00000-0000-4000-8000-00000000000a'$$,
  'S5 temoin: le proprietaire avance l installation');
select lives_ok(
  $$insert into public.onboarding_progress (tenant_id, step) values ('5ec00000-0000-4000-8000-00000000000a', 4)
      on conflict (tenant_id) do update set step = excluded.step$$,
  'S5 temoin: le proprietaire enregistre par upsert (chemin du parcours)');
select throws_ok(
  $$insert into public.onboarding_progress (tenant_id, step) values ('5ec00000-0000-4000-8000-00000000000b', 1)$$,
  '42501', null, 'S5: personne n ecrit le brouillon d un autre restaurant');

set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000103","role":"authenticated"}';
select is((select count(*)::int from public.onboarding_progress), 0,
  'S5: un gerant DESACTIVE ne lit plus le brouillon (avant: 2)');
select throws_ok(
  $$insert into public.onboarding_progress (tenant_id, step) values ('5ec00000-0000-4000-8000-00000000000a', 1)$$,
  '42501', null, 'S5: un gerant desactive n ecrit plus (avant: accepte)');

set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000104","role":"authenticated"}';
select is((select count(*)::int from public.onboarding_progress), 0,
  'S5: un gerant RETIRE ne lit plus le brouillon (avant: 2)');
update public.onboarding_progress set draft = '{"pirate": true}' where tenant_id = '5ec00000-0000-4000-8000-00000000000a';

set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000102","role":"authenticated"}';
select is((select count(*)::int from public.onboarding_progress), 0,
  'S5: un serveur en poste ne lit pas le brouillon (installation = proprietaire)');
update public.onboarding_progress set step = 6 where tenant_id = '5ec00000-0000-4000-8000-00000000000a';
reset role;
select is((select count(*)::int from public.onboarding_progress
            where tenant_id = '5ec00000-0000-4000-8000-00000000000a' and (step = 6 or draft ? 'pirate')), 0,
  'S5: ni le retire ni le serveur n ont modifie le brouillon (effet)');

-- ===========================================================================
-- S6 : le journal d'audit ne s'ecrit plus que par la fonction bornee
-- ===========================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000102","role":"authenticated","email":"serveur@sec.test"}';
select throws_ok(
  $$insert into public.audit_log (tenant_id, action, entity_type) values ('5ec00000-0000-4000-8000-00000000000a', 'refund', 'payment')$$,
  '42501', null, 'S6: un membre n insere plus de ligne libre par PostgREST (avant: accepte)');
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'refund', 'order')$$,
  '22023', null, 'S6: action hors liste refusee');
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'update', 'payment')$$,
  '22023', null, 'S6: entite hors liste refusee');
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'update', 'order', null,
      null, jsonb_build_object('x', repeat('a', 20000)))$$,
  '22023', null, 'S6: donnees de plus de 16 Kio refusees');
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000b', 'update', 'order')$$,
  '42501', null, 'S6: personne n ecrit dans le journal d un autre restaurant');
select lives_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'update', 'order',
      null, null, '{"status": "served"}', null,
      '5ec00000-0000-4000-8000-000000000101', 'patron@sec.test', 'owner')$$,
  'S6 temoin: un membre vivant journalise une operation de son restaurant');
reset role;
select is((select user_id::text || '/' || user_email from public.audit_log
            where tenant_id = '5ec00000-0000-4000-8000-00000000000a'),
  '5ec00000-0000-4000-8000-000000000102/serveur@sec.test',
  'S6: l auteur vient de la SESSION, pas des parametres (le serveur ne signe pas pour le patron)');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000103","role":"authenticated"}';
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'update', 'order')$$,
  '42501', null, 'S6: un membre desactive ne journalise plus');
reset role;

-- Debit : 120 lignes par minute et par personne.
insert into public.audit_log (tenant_id, user_id, action, entity_type)
select '5ec00000-0000-4000-8000-00000000000a', '5ec00000-0000-4000-8000-000000000101', 'update', 'order'
  from generate_series(1, 120);
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000101","role":"authenticated"}';
select throws_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000a', 'update', 'order')$$,
  '54000', null, 'S6: au-dela de 120 lignes par minute, la fonction refuse');
reset role;

set local role service_role;
set local "request.jwt.claims" = '{"role":"service_role"}';
select lives_ok(
  $$select public.ecrire_journal_audit('5ec00000-0000-4000-8000-00000000000b', 'delete', 'user',
      null, null, null, '{"phase": "demandee"}', '5ec00000-0000-4000-8000-000000000105', 'patron-b@sec.test', 'owner')$$,
  'S6 temoin: le serveur (service_role) journalise avec l auteur qu il fournit');
reset role;
select is((select user_email from public.audit_log where tenant_id = '5ec00000-0000-4000-8000-00000000000b'),
  'patron-b@sec.test', 'S6 temoin: auteur du serveur conserve (effet)');
select ok(not has_function_privilege('anon',
  'public.ecrire_journal_audit(uuid, text, text, uuid, jsonb, jsonb, jsonb, uuid, text, text)', 'EXECUTE'),
  'S6: la fonction n est pas executable sans connexion');

-- ===========================================================================
-- S7 : plus de lecture anonyme de la liste des restaurants
-- ===========================================================================
set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
select is((select count(*)::int from public.tenants), 0,
  'S7: la cle publique ne liste plus les restaurants (avant: tous les restaurants actifs)');
select is((select count(*)::int from public.get_tenant_by_slug('sec-a')), 1,
  'S7 temoin: la vitrine resout toujours SON restaurant par get_tenant_by_slug');
reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000105","role":"authenticated"}';
select is((select array_agg(slug)::text from public.tenants), '{sec-b}',
  'S7 temoin: un membre lit son restaurant, et lui seul');
reset role;

-- ===========================================================================
-- V3 : espace qr-designs borne a settings.edit (schema storage minimal)
-- ===========================================================================
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid);
create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
insert into storage.buckets (id, name, public) values ('qr-designs', 'qr-designs', true)
on conflict (id) do nothing;
\ir ../../migrations/20261204171400_stockage_qr_designs_droit_reglages.sql

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000102","role":"authenticated"}';
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('qr-designs', '5ec00000-0000-4000-8000-00000000000a/qr.png')$$,
  '42501', null, 'V3: un serveur ne depose plus de modele de QR (avant: accepte)');
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000103","role":"authenticated"}';
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('qr-designs', '5ec00000-0000-4000-8000-00000000000a/qr.png')$$,
  '42501', null, 'V3: un gerant desactive non plus (avant: accepte)');
set local "request.jwt.claims" = '{"sub":"5ec00000-0000-4000-8000-000000000101","role":"authenticated"}';
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('qr-designs', '5ec00000-0000-4000-8000-00000000000a/qr.png')$$,
  'V3 temoin: le proprietaire (settings.edit) depose un modele de QR');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('qr-designs', '5ec00000-0000-4000-8000-00000000000b/qr.png')$$,
  '42501', null, 'V3: personne ne depose dans le dossier d un autre restaurant');
reset role;

select * from finish();
rollback;

-- Fin de l'affectation du serveur quand la table se libere
-- (migration 20261214170000, PR #647).
--
-- Trois chemins qui ferment une session en SQL, chacun avec deux temoins
-- negatifs: la table de MEME numero d'un autre restaurant garde son
-- affectation, et une autre table du meme restaurant aussi.
--   1. record_tender (encaissement qui solde la table)
--   2. reassign_order_table (deplacement vers une table libre)
--   3. Offrir: offrir_commande puis close_table_session_if_settled (meme
--      enchainement que payment.service.ts)
--
-- Temoin negatif global: sans la migration, les trois "ended_at pose"
-- echouent (l'affectation reste active).
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/fin_affectation_a_la_fermeture.test.sql
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(20);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at, email_confirmed_at)
values
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'proprio-a@affect.local', 'x', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'serveur-a@affect.local', 'x', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'serveur-b@affect.local', 'x', now(), now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values
  ('ea000000-0000-4000-8000-00000000000a', 'affect-a', 'AFFECT A', true, 'pro', 'active', 'XOF'),
  ('eb000000-0000-4000-8000-00000000000b', 'affect-b', 'AFFECT B', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values
  ('ec000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-00000000000a', 'e1000000-0000-4000-8000-000000000001', 'proprio-a@affect.local', array['owner'], true),
  ('ec000000-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-00000000000a', 'e1000000-0000-4000-8000-000000000002', 'serveur-a@affect.local', array['waiter'], true),
  ('ec000000-0000-4000-8000-000000000003', 'eb000000-0000-4000-8000-00000000000b', 'e1000000-0000-4000-8000-000000000003', 'serveur-b@affect.local', array['waiter'], true);

insert into public.venues (id, tenant_id, slug, name, is_active)
values
  ('ed000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'salle-a', 'Salle A', true),
  ('ed000000-0000-4000-8000-00000000000b', 'eb000000-0000-4000-8000-00000000000b', 'salle-b', 'Salle B', true);

insert into public.zones (id, venue_id, tenant_id, name, prefix)
values
  ('ee000000-0000-4000-8000-00000000000a', 'ed000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'Terrasse', 'T'),
  ('ee000000-0000-4000-8000-00000000000b', 'ed000000-0000-4000-8000-00000000000b', 'eb000000-0000-4000-8000-00000000000b', 'Terrasse', 'T');

-- A: T1 (encaissement), T2 (deplacement), T3 (offert), T5 (temoin), T9 (destination libre).
-- B: T1, T2, T3, memes numeros que A.
insert into public.tables (id, zone_id, tenant_id, table_number, display_name, capacity, is_active)
values
  ('ef00000a-0000-4000-8000-000000000001', 'ee000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'T1', 'Table 1', 4, true),
  ('ef00000a-0000-4000-8000-000000000002', 'ee000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'T2', 'Table 2', 4, true),
  ('ef00000a-0000-4000-8000-000000000003', 'ee000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'T3', 'Table 3', 4, true),
  ('ef00000a-0000-4000-8000-000000000005', 'ee000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'T5', 'Table 5', 4, true),
  ('ef00000a-0000-4000-8000-000000000009', 'ee000000-0000-4000-8000-00000000000a', 'ea000000-0000-4000-8000-00000000000a', 'T9', 'Table 9', 4, true),
  ('ef00000b-0000-4000-8000-000000000001', 'ee000000-0000-4000-8000-00000000000b', 'eb000000-0000-4000-8000-00000000000b', 'T1', 'Table 1', 4, true),
  ('ef00000b-0000-4000-8000-000000000002', 'ee000000-0000-4000-8000-00000000000b', 'eb000000-0000-4000-8000-00000000000b', 'T2', 'Table 2', 4, true),
  ('ef00000b-0000-4000-8000-000000000003', 'ee000000-0000-4000-8000-00000000000b', 'eb000000-0000-4000-8000-00000000000b', 'T3', 'Table 3', 4, true);

insert into public.table_sessions (id, tenant_id, table_number)
values
  ('5f00000a-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-00000000000a', 'T1'),
  ('5f00000a-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-00000000000a', 'T2'),
  ('5f00000a-0000-4000-8000-000000000003', 'ea000000-0000-4000-8000-00000000000a', 'T3'),
  ('5f00000a-0000-4000-8000-000000000005', 'ea000000-0000-4000-8000-00000000000a', 'T5'),
  ('5f00000b-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-00000000000b', 'T1'),
  ('5f00000b-0000-4000-8000-000000000002', 'eb000000-0000-4000-8000-00000000000b', 'T2'),
  ('5f00000b-0000-4000-8000-000000000003', 'eb000000-0000-4000-8000-00000000000b', 'T3');

-- Une affectation active par table occupee (A: serveur A, B: serveur B).
insert into public.table_assignments (id, tenant_id, table_id, server_id, started_at)
values
  ('ab00000a-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', now() - interval '1 hour'),
  ('ab00000a-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000002', 'ec000000-0000-4000-8000-000000000002', now() - interval '1 hour'),
  ('ab00000a-0000-4000-8000-000000000003', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000003', 'ec000000-0000-4000-8000-000000000002', now() - interval '1 hour'),
  ('ab00000a-0000-4000-8000-000000000005', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000005', 'ec000000-0000-4000-8000-000000000002', now() - interval '1 hour'),
  ('ab00000b-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-00000000000b', 'ef00000b-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', now() - interval '1 hour'),
  ('ab00000b-0000-4000-8000-000000000002', 'eb000000-0000-4000-8000-00000000000b', 'ef00000b-0000-4000-8000-000000000002', 'ec000000-0000-4000-8000-000000000003', now() - interval '1 hour'),
  ('ab00000b-0000-4000-8000-000000000003', 'eb000000-0000-4000-8000-00000000000b', 'ef00000b-0000-4000-8000-000000000003', 'ec000000-0000-4000-8000-000000000003', now() - interval '1 hour');

-- Une commande servie et impayee par chemin (T5 garde la sienne: table occupee).
insert into public.orders (id, tenant_id, session_id, table_number, service_type, order_number, subtotal, total, status, payment_status, tip_amount)
values
  ('0d00000a-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-00000000000a', '5f00000a-0000-4000-8000-000000000001', 'T1', 'dine_in', 'AFF-1', 5000, 5000, 'served', 'pending', 0),
  ('0d00000a-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-00000000000a', '5f00000a-0000-4000-8000-000000000002', 'T2', 'dine_in', 'AFF-2', 5000, 5000, 'served', 'pending', 0),
  ('0d00000a-0000-4000-8000-000000000003', 'ea000000-0000-4000-8000-00000000000a', '5f00000a-0000-4000-8000-000000000003', 'T3', 'dine_in', 'AFF-3', 5000, 5000, 'served', 'pending', 0),
  ('0d00000a-0000-4000-8000-000000000005', 'ea000000-0000-4000-8000-00000000000a', '5f00000a-0000-4000-8000-000000000005', 'T5', 'dine_in', 'AFF-5', 5000, 5000, 'served', 'pending', 0);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- ------------------------------------------------ 1. record_tender solde T1
select lives_ok(
  $$ select public.record_tender('0d00000a-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_cash_tendered => 5000) $$,
  'record_tender: encaissement complet de T1');

-- ----------------------------------------- 2. reassign_order_table vide T2
select lives_ok(
  $$ select public.reassign_order_table('0d00000a-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-00000000000a', 'T9') $$,
  'reassign_order_table: la commande de T2 part sur T9');

-- ------------------------------- 3. Offrir T3 puis fermeture (chemin applicatif)
select is(public.offrir_commande('0d00000a-0000-4000-8000-000000000003', 'ea000000-0000-4000-8000-00000000000a', 'Geste commercial'),
  true, 'offrir_commande: la commande de T3 est offerte');
select is(public.close_table_session_if_settled('5f00000a-0000-4000-8000-000000000003', 'ea000000-0000-4000-8000-00000000000a'),
  'closed', 'Offrir: la session de T3 se ferme');

reset role;

-- Les trois sessions de A sont bien fermees (sinon le test ne prouve rien).
select is((select count(*)::int from public.table_sessions
            where tenant_id = 'ea000000-0000-4000-8000-00000000000a'
              and table_number in ('T1', 'T2', 'T3') and status = 'closed'),
  3, 'les sessions T1, T2 et T3 de A sont fermees');

-- Temoins positifs: l'affectation de la table liberee est terminee.
select isnt((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000001'),
  null, 'record_tender: l affectation de T1 (A) est terminee');
select isnt((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000002'),
  null, 'reassign_order_table: l affectation de T2 (A) est terminee');
select isnt((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000003'),
  null, 'Offrir: l affectation de T3 (A) est terminee');

-- Temoins negatifs: meme numero dans un autre restaurant.
select is((select ended_at from public.table_assignments where id = 'ab00000b-0000-4000-8000-000000000001'),
  null, 'record_tender: T1 du restaurant B reste affectee');
select is((select ended_at from public.table_assignments where id = 'ab00000b-0000-4000-8000-000000000002'),
  null, 'reassign_order_table: T2 du restaurant B reste affectee');
select is((select ended_at from public.table_assignments where id = 'ab00000b-0000-4000-8000-000000000003'),
  null, 'Offrir: T3 du restaurant B reste affectee');

-- Temoin negatif: une autre table du meme restaurant.
select is((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000005'),
  null, 'T5 du restaurant A (toujours occupee) reste affectee');

-- Une fermeture deja faite ne retouche rien (idempotence de la transition).
update public.table_assignments set ended_at = null where id = 'ab00000a-0000-4000-8000-000000000001';
update public.table_sessions set status = 'closed' where id = '5f00000a-0000-4000-8000-000000000001';
select is((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000001'),
  null, 'closed -> closed ne declenche rien');

-- Reouverture puis nouvelle fermeture de T3 (closed -> open -> closed).
-- Comportement voulu: la seconde fermeture termine les affectations
-- commencees apres la reouverture; une affectation qui commence APRES la
-- fermeture (started_at > closed_at) reste active; le reste n'est pas touche.
update public.table_sessions set status = 'open', closed_at = null
 where id = '5f00000a-0000-4000-8000-000000000003';
insert into public.table_assignments (id, tenant_id, table_id, server_id, started_at)
values
  ('ab00000a-0000-4000-8000-000000000031', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000003', 'ec000000-0000-4000-8000-000000000002', now() - interval '1 minute'),
  ('ab00000a-0000-4000-8000-000000000032', 'ea000000-0000-4000-8000-00000000000a', 'ef00000a-0000-4000-8000-000000000003', 'ec000000-0000-4000-8000-000000000002', now() + interval '5 minutes');
select is((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000031'),
  null, 'reouverture (closed -> open): rien n est termine');

update public.table_sessions set status = 'closed', closed_at = now()
 where id = '5f00000a-0000-4000-8000-000000000003';
select isnt((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000031'),
  null, 'seconde fermeture: l affectation prise apres la reouverture est terminee');
select is((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000032'),
  null, 'une affectation commencee apres la fermeture reste active');
select is((select ended_at from public.table_assignments where id = 'ab00000b-0000-4000-8000-000000000003'),
  null, 'seconde fermeture: T3 du restaurant B reste affectee');
select is((select ended_at from public.table_assignments where id = 'ab00000a-0000-4000-8000-000000000005'),
  null, 'seconde fermeture: T5 du restaurant A reste affectee');

-- La fonction du declencheur n'est pas appelable par les roles exposes.
select ok(not has_function_privilege('authenticated', 'public.terminer_affectation_a_la_fermeture()', 'EXECUTE'),
  'authenticated ne peut pas appeler la fonction du declencheur');
select ok(not has_function_privilege('anon', 'public.terminer_affectation_a_la_fermeture()', 'EXECUTE'),
  'anon ne peut pas appeler la fonction du declencheur');

select * from finish();
rollback;

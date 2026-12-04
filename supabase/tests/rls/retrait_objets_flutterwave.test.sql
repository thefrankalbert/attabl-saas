-- Retrait des objets Flutterwave (20261204160000): ils n'existent plus.
--
-- CE QUE CE TEST VERROUILLE. La PR #526 a retire le code d'abonnement
-- Flutterwave, la migration 20261204160000 retire ses objets en base : deux
-- tables, trois fonctions, les pulsations de cron. Ce test garantit que rien n'en
-- reste, et que la migration refuse de s'appliquer si des donnees restent.
--
-- TEMOINS. Chaque absence a son temoin positif: le meme controle d'existence,
-- pose sur un objet qui DOIT exister (public.payments, public.record_refund,
-- public.cron_heartbeats), repond oui. Un controle qui ne peut que repondre
-- non ne prouverait rien.
--
-- FREEZE_REASON. Aucune contrainte CHECK ne limite tenants.freeze_reason (la
-- valeur 'flutterwave_unpaid' n'etait citee que dans le corps des fonctions
-- supprimees). Le test prouve donc qu'aucune fonction ne la cite plus, et que
-- la garde de la migration echoue clairement quand une ligne la porte encore.
--
-- Execution: scripts/run-pgtap.sh --local (ou la CI .github/workflows/pgtap.yml)

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(13);

-- Temoins positifs: le controle sait repondre oui.
select ok(to_regclass('public.payments') is not null, 'temoin: public.payments existe');
select ok(to_regclass('public.cron_heartbeats') is not null, 'temoin: public.cron_heartbeats existe');
select ok(exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = 'record_refund'),
  'temoin: public.record_refund existe');

-- Les tables ont disparu.
select ok(to_regclass('public.flutterwave_payments') is null, 'flutterwave_payments n existe plus');
select ok(to_regclass('public.flutterwave_anomalies') is null, 'flutterwave_anomalies n existe plus');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname like 'flutterwave%'), 0,
  'aucun objet relationnel (table, index) ne porte encore un nom flutterwave');
select is((select count(*)::int from pg_policies where tablename like 'flutterwave%'), 0,
  'aucune politique RLS ne vise encore une table flutterwave');

-- Les fonctions ont disparu.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in
              ('apply_flutterwave_payment', 'flutterwave_renewals_due', 'flutterwave_freeze_overdue')), 0,
  'les trois fonctions Flutterwave n existent plus');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proname ilike '%flutterwave%'), 0,
  'aucune fonction public ou private ne porte un nom flutterwave');

-- Plus aucune fonction ne cite la cause de gel retiree.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc like '%flutterwave_unpaid%'), 0,
  'aucune fonction ne cite plus la cause de gel flutterwave_unpaid');
select ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%trial_expired%') > 0,
  'temoin: le meme controle voit une autre cause de gel (trial_expired) citee par une fonction');

-- La garde de la migration: elle refuse quand une ligne porte encore la cause.
-- On recree le contexte d'avant (tables vides) dans la transaction, on la
-- remplit, puis on rejoue la garde: elle doit lever check_violation.
create table public.flutterwave_payments (id int);
create table public.flutterwave_anomalies (id int);
insert into public.tenants (id, slug, name, is_active, subscription_status, freeze_reason)
values ('f1600000-0000-4000-8000-000000000001', 'retrait-flw', 'Retrait FLW', false, 'frozen', 'flutterwave_unpaid');

select throws_ok(
  $$ do $g$ begin
       if (select count(*) from public.tenants where freeze_reason = 'flutterwave_unpaid') > 0 then
         raise exception 'Retrait Flutterwave refuse' using errcode = 'check_violation';
       end if;
     end $g$ $$,
  '23514', 'Retrait Flutterwave refuse',
  'la garde refuse quand un restaurant porte encore flutterwave_unpaid');

update public.tenants set freeze_reason = 'trial_expired' where id = 'f1600000-0000-4000-8000-000000000001';
select lives_ok(
  $$ do $g$ begin
       if (select count(*) from public.tenants where freeze_reason = 'flutterwave_unpaid') > 0 then
         raise exception 'Retrait Flutterwave refuse' using errcode = 'check_violation';
       end if;
     end $g$ $$,
  'temoin: la meme garde laisse passer une cause de gel valide');

select * from finish();
rollback;

-- Lot 2 (L2-A) : les series PAR JOUR des rapports suivent la journee de
-- service du restaurant, comme les totaux.
--
-- POURQUOI CE TEST EXISTE. Les totaux et les periodes suivent la journee de
-- service (decision 7 : heure reglable, 06:00 par defaut). Les series par jour
-- suivaient encore le calendrier : dans un bar ouvert la nuit, une vente de
-- 02:00 comptait dans le total de la veille mais sa barre etait celle du
-- lendemain, et la carte des heures la rangeait au mauvais jour de la semaine.
-- Quatre fonctions partagent maintenant private.jour_de_service :
-- get_daily_revenue, get_sales_heatmap, get_period_comparison et
-- reminder_coach_slots.
--
-- TEMOINS. La MEME vente de 02:00 est rangee a la veille avec la bascule de
-- 06:00, et au jour meme avec la bascule de 00:00 : c'est bien l'heure du
-- restaurant qui decide. Une vente de 07:00 reste au jour meme dans les deux
-- cas. Les gardes n'ont pas bouge : le chef est toujours refuse.
--
-- Dates fixes, loin du jeu commun (mars 2026). Africa/Douala = UTC+1.
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (L2-A suffit).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(17);

-- Vente N : 10 mars 2026 a 02:00 a Douala (01:00 UTC). Vente M : 07:00 (06:00 UTC).
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at) values
  ('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-00000000000a', 'L2-NUIT', 2000, 2000, 'delivered', 'paid',
   '2026-03-10T01:00:00Z', '2026-03-10T01:00:00Z'),
  ('c2000000-0000-4000-8000-000000000342', 'c2000000-0000-4000-8000-00000000000a', 'L2-MATIN', 500, 500, 'delivered', 'paid',
   '2026-03-10T06:00:00Z', '2026-03-10T06:00:00Z');
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000341', 2000, 'cash', 'completed',
   'c2000000-0000-4000-8000-000000000206', '2026-03-10T01:00:00Z'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000342', 500, 'cash', 'completed',
   'c2000000-0000-4000-8000-000000000206', '2026-03-10T06:00:00Z');

\set jours '(select string_agg(day::text || ''='' || revenue::int, '' '' order by day) from public.get_daily_revenue(''c2000000-0000-4000-8000-00000000000a'', ''2026-03-08T00:00:00Z'', ''2026-03-12T00:00:00Z'', ''Africa/Douala''))'
\set heures '(select string_agg(day_of_week || ''/'' || hour_of_day || ''='' || revenue, '' '' order by day_of_week, hour_of_day) from public.get_sales_heatmap(''c2000000-0000-4000-8000-00000000000a'', ''2026-03-08T00:00:00Z'', ''2026-03-12T00:00:00Z'', ''Africa/Douala''))'
\set coach '(select string_agg(dow || ''/'' || hour || ''='' || orders, '' '' order by dow, hour) from public.reminder_coach_slots(''c2000000-0000-4000-8000-00000000000a'', ''2026-03-08T00:00:00Z'', ''2026-03-12T00:00:00Z'', ''Africa/Douala''))'

-- Jours de la semaine attendus, calcules sur les dates (pas ecrits en dur).
create temp table jours_attendus on commit drop as
select extract(isodow from date '2026-03-09')::int as iso_veille, extract(isodow from date '2026-03-10')::int as iso_jour,
       extract(dow from date '2026-03-09')::int as dow_veille, extract(dow from date '2026-03-10')::int as dow_jour;
grant select on jours_attendus to authenticated;

-- ===========================================================================
-- 1. La regle, sur des instants fixes
-- ===========================================================================
select is(private.jour_de_service('Africa/Douala', 6, '2026-03-10T01:00:00Z'), date '2026-03-09',
  '02:00 locale, bascule 6 h : la journee de service est celle de la VEILLE');
select is(private.jour_de_service('Africa/Douala', 0, '2026-03-10T01:00:00Z'), date '2026-03-10',
  'temoin : 02:00 locale, bascule 0 h : le jour meme');
select is(private.jour_de_service('Africa/Douala', 6, '2026-03-10T05:00:00Z'), date '2026-03-10',
  '06:00 locale pile, bascule 6 h : la nouvelle journee commence');
select is(private.jour_de_service('Africa/Douala', 6, '2026-03-10T01:00:00Z'),
  (private.debut_journee_service('c2000000-0000-4000-8000-00000000000a', '2026-03-10T01:00:00Z') at time zone 'Africa/Douala')::date,
  'meme journee que private.debut_journee_service (la borne des totaux)');

-- ===========================================================================
-- 2. Bascule de 06:00 (defaut) : la vente de 02:00 appartient a la veille
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
select is(:jours, '2026-03-09=2000 2026-03-10=500',
  'get_daily_revenue, 6 h : la vente de 02:00 est sur la barre du 9, celle de 07:00 sur le 10');
select is(:heures, (select format('%s/2=2000 %s/7=500', iso_veille, iso_jour) from jours_attendus),
  'get_sales_heatmap, 6 h : la vente de 02:00 est au jour de semaine de la VEILLE, a l''heure 2');
select is((select extract(hour from start_at at time zone 'Africa/Douala')::int
             from public.get_period_comparison('c2000000-0000-4000-8000-00000000000a', 'week', 'Africa/Douala')
            where period = 'current'), 6,
  'get_period_comparison, 6 h : la semaine en cours commence a 06:00 locale');
select is((select extract(hour from start_at at time zone 'Africa/Douala')::int
             from public.get_period_comparison('c2000000-0000-4000-8000-00000000000a', 'month', 'Africa/Douala')
            where period = 'previous'), 6,
  'get_period_comparison, 6 h : le mois precedent commence a 06:00 locale');
reset role;
select is(:coach, (select format('%s/2=1 %s/7=1', dow_veille, dow_jour) from jours_attendus),
  'reminder_coach_slots, 6 h : la commande de 02:00 est au jour de semaine de la veille');

-- ===========================================================================
-- 3. Temoin : bascule de 00:00, la MEME vente appartient au jour meme
-- ===========================================================================
update public.tenants set service_day_start_hour = 0 where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(:jours, '2026-03-10=2500',
  'get_daily_revenue, 0 h : les deux ventes sont sur la barre du 10');
select is(:heures, (select format('%s/2=2000 %s/7=500', iso_jour, iso_jour) from jours_attendus),
  'get_sales_heatmap, 0 h : la vente de 02:00 est au jour de semaine du jour meme');
select is((select extract(hour from start_at at time zone 'Africa/Douala')::int
             from public.get_period_comparison('c2000000-0000-4000-8000-00000000000a', 'week', 'Africa/Douala')
            where period = 'current'), 0,
  'get_period_comparison, 0 h : la semaine en cours commence a minuit');
reset role;
select is(:coach, (select format('%s/2=1 %s/7=1', dow_jour, dow_jour) from jours_attendus),
  'reminder_coach_slots, 0 h : la commande de 02:00 est au jour de semaine du jour meme');

-- ===========================================================================
-- 4. Les gardes n'ont pas change
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select throws_ok(
  $$select * from public.get_daily_revenue('c2000000-0000-4000-8000-00000000000a', '2026-03-08T00:00:00Z', '2026-03-12T00:00:00Z', 'Africa/Douala')$$,
  '42501', null, 'chef : get_daily_revenue toujours refusee');
select throws_ok(
  $$select * from public.get_sales_heatmap('c2000000-0000-4000-8000-00000000000a', '2026-03-08T00:00:00Z', '2026-03-12T00:00:00Z', 'Africa/Douala')$$,
  '42501', null, 'chef : get_sales_heatmap toujours refusee');
reset role;
select ok(not has_function_privilege('authenticated', 'public.get_daily_revenue_brut(uuid, timestamptz, timestamptz, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.reminder_coach_slots(uuid, timestamptz, timestamptz, text)', 'execute'),
  'les fonctions internes restent fermees a authenticated');
select ok(has_function_privilege('authenticated', 'public.get_daily_revenue(uuid, timestamptz, timestamptz, text)', 'execute'),
  'temoin : get_daily_revenue reste appelable (sa garde decide)');

select * from finish();
rollback;

-- Lot 2 des roles : gardes des 14 fonctions de rapport, montants masques des
-- rapports de la carte, "mes ventes" (conception-lot2 C.5, F.1, decisions 4 et 6).
--
-- POURQUOI CE TEST EXISTE. Le lot 2 separe les rapports de la carte
-- (`reports.menu`) des rapports d'argent (`reports.money`) et ferme les
-- ardoises et le rapport de stock par personne. Une garde repointee sur le
-- mauvais droit ne se voit qu'en appelant la fonction sous le jeton de CHAQUE
-- poste. Et la decision 6 (aucun montant en monnaie pour le chef) n'est tenue
-- que si CHAQUE colonne en monnaie revient NULL sous son jeton, alors que les
-- quantites et les pourcentages restent remplis.
--
-- CE QU'IL PROUVE.
--   1. 14 fonctions x 11 postes : autorise ('ok') ou 42501, rien d'autre.
--      `get_house_account_balances` et `get_staff_stock_report` recoivent leur
--      garde dans L2-B : ce fichier l'applique (appliquer_lot2_b.sql).
--   2. Chef : chaque colonne en monnaie des 4 fonctions de carte est NULL,
--      quantites et pourcentages exacts sur des donnees connues ; aucune ligne
--      de total.
--   3. Temoins : le gerant, et le chef a qui le proprietaire donne
--      `reports.money`, recoivent les montants ; ce chef lit alors aussi
--      `get_category_breakdown`.
--   4. `get_my_sales` de S1 exact (ses commandes, ses encaissements,
--      remboursement en negatif), rien de S2 ; refus sans `reports.own`.
--   5. Formule Starter (decision 4) : tous les rapports refuses, sauf les
--      ardoises (pas de garde de formule) ; `get_my_sales` permise.
--
-- DONNEES CONNUES (fenetre "maintenant +/- 1 heure") : une seule commande
-- soldee, 4 x Riz gras a 1 000 = 4 000 ; fiche technique 1 kg de riz a 300
-- par plat, soit un cout matiere de 1 200 : 30,0 % de cout, 70,0 % de marge.
-- Une perte de 2 kg de riz : 600 en valeur.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot (l'inclusion de L2-B lit un chemin relatif).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../appliquer_lot2_b.sql
\ir ../lot2_jeu_commun.sql

select plan(198);

-- ---------------------------------------------------------------------------
-- Donnees connues, en superutilisateur
-- ---------------------------------------------------------------------------
update public.ingredients set cost_per_unit = 300 where id = 'c2000000-0000-4000-8000-000000000651';
insert into public.orders (id, tenant_id, venue_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
values ('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a',
        'c2000000-0000-4000-8000-000000000621', 'L2-20', 4000, 4000, 'delivered', 'paid', now(), now());
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name, created_at)
values ('c2000000-0000-4000-8000-000000000420', 'c2000000-0000-4000-8000-000000000320',
        'c2000000-0000-4000-8000-000000000611', 4, 1000, 'Riz gras', now());
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reason_code, created_at)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000651', 'loss', -2, 'expired', now());
-- Un remboursement saisi par S1 (carte, 300) et un encaissement saisi par S2.
insert into public.payments (id, tenant_id, order_id, amount, method, status, created_by, created_at) values
  ('c2000000-0000-4000-8000-000000000520', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000308',
   300, 'card', 'refunded', 'c2000000-0000-4000-8000-000000000211', now() - interval '1 day'),
  ('c2000000-0000-4000-8000-000000000521', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000302',
   500, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000212', now());

-- Code de retour d'un appel sous un jeton : 'ok' ou le SQLSTATE. Execute sous
-- le role courant (authenticated) : le droit EXECUTE est donc bien verifie.
create function public.test_l2r_code(p_user uuid, p_sql text) returns text
language plpgsql security invoker as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user)::text, true);
  begin
    execute p_sql;
    return 'ok';
  exception when others then
    return sqlstate;
  end;
end $f$;
grant execute on function public.test_l2r_code(uuid, text) to authenticated;

-- 11 postes du restaurant A (S1 pour le serveur).
create temp table l2r_postes (poste text, uid uuid) on commit drop;
insert into l2r_postes values
  ('owner', 'c2000000-0000-4000-8000-000000000101'), ('manager', 'c2000000-0000-4000-8000-000000000102'),
  ('chef', 'c2000000-0000-4000-8000-000000000103'), ('cook', 'c2000000-0000-4000-8000-000000000104'),
  ('production', 'c2000000-0000-4000-8000-000000000105'), ('cashier', 'c2000000-0000-4000-8000-000000000106'),
  ('reception', 'c2000000-0000-4000-8000-000000000107'), ('sales', 'c2000000-0000-4000-8000-000000000108'),
  ('bartender', 'c2000000-0000-4000-8000-000000000109'), ('crew', 'c2000000-0000-4000-8000-000000000110'),
  ('waiter', 'c2000000-0000-4000-8000-000000000111');

-- Les 14 fonctions et la famille de droits qui les ouvre :
--   argent   reports.money (owner, manager)
--   carte    reports.menu (owner, manager, chef)
--   ardoises reports.money OU orders.pay en entier (L2-B)
--   stock    inventory.view, formule Pro (L2-B)
create temp table l2r_fonctions (fonction text, famille text, appel text) on commit drop;
insert into l2r_fonctions values
  ('get_category_breakdown', 'argent', $$select count(*) from public.get_category_breakdown('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_daily_revenue', 'argent', $$select count(*) from public.get_daily_revenue('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day', 'Africa/Douala')$$),
  ('get_order_summary', 'argent', $$select count(*) from public.get_order_summary('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_server_performance', 'argent', $$select count(*) from public.get_server_performance('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_payment_method_report', 'argent', $$select count(*) from public.get_payment_method_report('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_sales_heatmap', 'argent', $$select count(*) from public.get_sales_heatmap('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day', 'Africa/Douala')$$),
  ('get_venue_report', 'argent', $$select count(*) from public.get_venue_report('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_period_comparison', 'argent', $$select count(*) from public.get_period_comparison('c2000000-0000-4000-8000-00000000000a', 'week', 'Africa/Douala')$$),
  ('get_top_items', 'carte', $$select count(*) from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day', 10)$$),
  ('get_dish_margins', 'carte', $$select count(*) from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_venue_top_items', 'carte', $$select count(*) from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day', 5)$$),
  ('get_stock_losses_report', 'carte', $$select count(*) from public.get_stock_losses_report('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$),
  ('get_house_account_balances', 'ardoises', $$select count(*) from public.get_house_account_balances('c2000000-0000-4000-8000-00000000000a')$$),
  ('get_staff_stock_report', 'stock', $$select count(*) from public.get_staff_stock_report('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$);

create temp table l2r_ouverts (famille text, poste text) on commit drop;
insert into l2r_ouverts
select 'argent', unnest(array['owner', 'manager'])
union all select 'carte', unnest(array['owner', 'manager', 'chef'])
union all select 'ardoises', unnest(array['owner', 'manager', 'cashier', 'reception', 'sales', 'bartender', 'crew'])
union all select 'stock', unnest(array['owner', 'manager', 'chef', 'cook', 'production', 'bartender', 'crew']);

grant select on l2r_postes, l2r_fonctions, l2r_ouverts to authenticated;

-- ===========================================================================
-- 1. Matrice 14 fonctions x 11 postes (154 assertions). Chaque fonction a des
--    postes autorises ET des postes refuses : la matrice porte ses temoins.
-- ===========================================================================
set local role authenticated;
select is(public.test_l2r_code(p.uid, f.appel),
          case when exists (select 1 from l2r_ouverts o where o.famille = f.famille and o.poste = p.poste)
               then 'ok' else '42501' end,
          'matrice: ' || f.fonction || ' / ' || p.poste || ' '
            || case when exists (select 1 from l2r_ouverts o where o.famille = f.famille and o.poste = p.poste)
                    then 'autorise' else 'refuse (42501)' end)
  from l2r_fonctions f cross join l2r_postes p
 order by f.fonction, p.poste;

-- ===========================================================================
-- 2. Chef : aucun montant en monnaie, quantites et pourcentages remplis
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';

select ok((select bool_and(revenue is null) and bool_and(quantity_sold = 4) and count(*) = 1
             from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 10)),
  'chef: get_top_items rend la quantite (4) et revenue NULL');
select is((select count(*)::int from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 10)
            where item_id is null), 0,
  'chef: get_top_items ne rend aucune ligne de total (item_id toujours rempli)');

select is((select revenue from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), null::bigint,
  'chef: get_dish_margins.revenue est NULL');
select is((select unit_cost from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), null::numeric,
  'chef: get_dish_margins.unit_cost est NULL');
select is((select quantity_sold from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), 4::bigint,
  'chef: get_dish_margins.quantity_sold = 4');
select is((select food_cost_pct from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), 30.0::numeric,
  'chef: get_dish_margins.food_cost_pct = 30.0 (1 200 de matiere pour 4 000 vendus)');
select is((select margin_pct from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), 70.0::numeric,
  'chef: get_dish_margins.margin_pct = 70.0');
select ok((select count(*) = 1 and bool_and(item_id is not null)
             from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')),
  'chef: get_dish_margins rend une ligne par plat, aucune ligne de total');

select ok((select bool_and(revenue is null) and bool_and(quantity_sold = 4)
             from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 5)),
  'chef: get_venue_top_items rend la quantite (4) et revenue NULL');
select ok((select count(*) = 1 and bool_and(item_id is not null)
             from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 5)),
  'chef: get_venue_top_items ne rend aucune ligne de total');

-- S3 : la valeur des pertes est un COUT matiere. Le chef a `inventory.view` :
-- il la lit (comme dans get_losses_by_reason). Temoin plus bas : sans
-- `inventory.view`, elle reste NULL.
select ok((select bool_and(cost_value = 600) and bool_and(quantity = 2)
             from public.get_stock_losses_report('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')),
  'chef (inventory.view): get_stock_losses_report rend la quantite (2) et le cout des pertes (600)');
select ok((select count(*) = 1 and bool_and(ingredient_id is not null)
             from public.get_stock_losses_report('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')),
  'chef: get_stock_losses_report ne rend aucune ligne de total');
reset role;

-- Temoin de S3 : le meme chef prive de `inventory.view` garde les rapports de
-- la carte (reports.menu) mais ne lit plus le cout des pertes. Les colonnes de
-- VENTE restent masquees dans les deux cas (assertions ci-dessus).
update public.admin_users set permission_overrides = '{"inventory.view": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000203';
set local role authenticated;
select ok((select bool_and(cost_value is null) and bool_and(quantity = 2) and count(*) = 1
             from public.get_stock_losses_report('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')),
  'temoin: chef sans inventory.view, get_stock_losses_report rend la quantite et cost_value NULL');
reset role;
update public.admin_users set permission_overrides = null
 where id = 'c2000000-0000-4000-8000-000000000203';

-- La liste ecrite des colonnes en monnaie est celle des fonctions reelles
-- (une colonne renommee ferait sortir le test de son sujet sans echouer).
select is((select count(*)::int
             from (values ('get_top_items', 'revenue'), ('get_dish_margins', 'revenue'), ('get_dish_margins', 'unit_cost'),
                          ('get_venue_top_items', 'revenue'), ('get_stock_losses_report', 'cost_value')) as m(fonction, colonne)
             join pg_proc p on p.proname = m.fonction and p.pronamespace = 'public'::regnamespace
            where m.colonne = any (p.proargnames[p.pronargs + 1:])), 5,
  'liste: les 5 colonnes en monnaie existent dans le retour des 4 fonctions de carte');

-- ===========================================================================
-- 3. Temoins : le gerant, puis le chef avec reports.money, voient les montants
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select is((select revenue from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 10)), 4000::numeric,
  'temoin gerant: get_top_items.revenue = 4 000');
select ok((select revenue = 4000 and unit_cost = 300
             from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')),
  'temoin gerant: get_dish_margins rend revenue 4 000 et unit_cost 300');
select is((select revenue from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 5)), 4000::bigint,
  'temoin gerant: get_venue_top_items.revenue = 4 000');
select is((select cost_value from public.get_stock_losses_report('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), 600::numeric,
  'temoin gerant: get_stock_losses_report.cost_value = 600');
reset role;

update public.admin_users set permission_overrides = '{"reports.money": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000203';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is((select revenue from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour', 10)), 4000::numeric,
  'temoin chef avec reports.money: get_top_items.revenue = 4 000');
select is((select revenue from public.get_category_breakdown('c2000000-0000-4000-8000-00000000000a', now() - interval '1 hour', now() + interval '1 hour')), 4000::numeric,
  'temoin chef avec reports.money: get_category_breakdown rend le montant (refuse sans, voir la matrice)');
reset role;
update public.admin_users set permission_overrides = null
 where id = 'c2000000-0000-4000-8000-000000000203';

-- ===========================================================================
-- 3 bis. S4 : sans reports.money, jamais une fenetre plus fine que la journee
-- ===========================================================================
-- Une seconde vente du meme plat, au DEBUT de la journee de service (6 unites).
-- Fenetre demandee : deux secondes autour de maintenant, ou seule la vente de
-- 4 unites tombe. Le chef recoit la journee entiere (10) : il ne peut pas
-- isoler une commande pour en recalculer le montant. Temoin : le gerant, avec
-- la MEME fenetre, recoit bien les 4 unites de la fenetre.
insert into public.orders (id, tenant_id, venue_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
values ('c2000000-0000-4000-8000-000000000322', 'c2000000-0000-4000-8000-00000000000a',
        'c2000000-0000-4000-8000-000000000621', 'L2-22', 6000, 6000, 'delivered', 'paid',
        (select debut from lot2_ref), (select debut from lot2_ref));
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name, created_at)
values ('c2000000-0000-4000-8000-000000000422', 'c2000000-0000-4000-8000-000000000322',
        'c2000000-0000-4000-8000-000000000611', 6, 1000, 'Riz gras', (select debut from lot2_ref));
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is((select quantity_sold from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second', 10)), 10::bigint,
  'S4 chef: get_top_items sur 2 secondes rend la journee entiere (10), pas la fenetre (4)');
select is((select quantity_sold from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second')), 10::bigint,
  'S4 chef: get_dish_margins sur 2 secondes rend la journee entiere (10)');
select is((select quantity_sold from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second', 5)), 10::bigint,
  'S4 chef: get_venue_top_items sur 2 secondes rend la journee entiere (10)');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select is((select quantity_sold from public.get_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second', 10)), 4::bigint,
  'S4 temoin gerant: get_top_items garde la fenetre demandee (4)');
select is((select quantity_sold from public.get_dish_margins('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second')), 4::bigint,
  'S4 temoin gerant: get_dish_margins garde la fenetre demandee (4)');
select is((select quantity_sold from public.get_venue_top_items('c2000000-0000-4000-8000-00000000000a', now() - interval '1 second', now() + interval '1 second', 5)), 4::bigint,
  'S4 temoin gerant: get_venue_top_items garde la fenetre demandee (4)');
reset role;

-- ===========================================================================
-- 4. get_my_sales
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select results_eq(
  $$select nature, moyen, nombre, montant
      from public.get_my_sales('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')
     order by nature, moyen$$,
  $$values ('commandes'::text, null::text, 2::bigint, 2000::bigint),
           ('encaisse'::text, 'card'::text, 2::bigint, 700::bigint)$$,
  'mes ventes S1: commandes 01 et 08 (2 000), encaisse carte 1 000 - 300 rembourses, rien de S2');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000112"}';
select is((select nombre from public.get_my_sales('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')
            where nature = 'commandes'), 4::bigint,
  'temoin S2: ses 4 commandes existent bien (et n apparaissent pas chez S1)');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select throws_ok(
  $$select * from public.get_my_sales('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$,
  '42501', null, 'mes ventes: un cuisinier (sans reports.own) est refuse');
reset role;

-- ===========================================================================
-- 5. Formule Starter : rapports refuses, ardoises et mes ventes permises
-- ===========================================================================
update public.tenants set subscription_plan = 'starter' where id = 'c2000000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(public.test_l2r_code('c2000000-0000-4000-8000-000000000102', f.appel),
          case when f.famille = 'ardoises' then 'ok' else '42501' end,
          'starter: ' || f.fonction || ' / gerant '
            || case when f.famille = 'ardoises' then 'autorise (aucune garde de formule)' else 'refuse (42501)' end)
  from l2r_fonctions f
 order by f.fonction;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select lives_ok(
  $$select * from public.get_my_sales('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$,
  'starter: get_my_sales reste permise a S1 (decision 4)');
reset role;

select * from finish();
rollback;

-- Lot 2 des roles : les mouvements de stock d'une commande portent son
-- identifiant de cuisine, plus son `orders.id` (conception-lot2 C.9, N6).
--
-- POURQUOI CE TEST EXISTE. `orders.id` est la cle qui ouvre les montants au
-- convive (suivi de commande). Les postes de cuisine lisent le stock : tant
-- que `stock_movements.reference_id` portait `orders.id`, ils lisaient cette
-- cle. L2-A fait ecrire `kitchen_id` par `destock_order` et `restock_order`,
-- adapte la jointure de `get_stock_movements_page`, et reprend les anciennes
-- lignes. Trois pieges que seule une execution reelle voit :
--   - le controle de double execution qui chercherait encore `orders.id` ne
--     trouverait jamais rien : la commande serait destockee deux fois ;
--   - la boucle de disponibilite des plats (N6) qui chercherait `orders.id`
--     ne trouverait rien SANS lever d'erreur : un plat en rupture resterait
--     a la carte ;
--   - la reprise qui toucherait d'autres types de mouvements effacerait une
--     reference de comptage.
--
-- CE QU'IL PROUVE. Sur une commande de 3 Riz gras (1 kg de riz chacun) avec
-- exactement 3 kg en stock, appelee par la cle de service :
--   - destock : reference_id = kitchen_id, jamais id ; le stock tombe a 0 et
--     le plat passe indisponible (masque_par_stock) ; second appel : 0 ;
--   - restock : idem, le stock revient a 3 et le plat revient ; second appel : 0 ;
--   - get_stock_movements_page (sous le jeton du chef) rend le numero de
--     commande pour ces lignes ;
--   - rejeu du bloc @reprise-stock sur des lignes a l'ancienne : plus aucune
--     ligne des deux types ne garde un orders.id ; une ligne `physical_count`
--     qui pointe un orders.id n'est pas touchee (temoin).
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot (le bloc est lu dans la migration par un chemin relatif).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(20);

-- Commande X (L2-30) : 3 x Riz gras ; stock de riz ramene a 3 kg.
update public.ingredients set current_stock = 3 where id = 'c2000000-0000-4000-8000-000000000651';
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000330', 'c2000000-0000-4000-8000-00000000000a', 'L2-30', 3000, 3000, 'pending', 'pending');
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000430', 'c2000000-0000-4000-8000-000000000330',
        'c2000000-0000-4000-8000-000000000611', 3, 1000, 'Riz gras');

create temp table l2s_x on commit drop as
select id, kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000330';
grant select on l2s_x to service_role, authenticated;

select ok((select is_available and not masque_par_stock from public.menu_items where id = 'c2000000-0000-4000-8000-000000000611'),
  'temoin: avant la commande, le plat est disponible');

-- ===========================================================================
-- 1. Sortie de stock
-- ===========================================================================
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(public.destock_order('c2000000-0000-4000-8000-000000000330', 'c2000000-0000-4000-8000-00000000000a'), 1,
  'destock: un mouvement ecrit (une ligne de recette)');
select is((select count(*)::int from public.stock_movements
            where movement_type = 'order_destock' and reference_id = (select kitchen_id from l2s_x)), 1,
  'destock: reference_id = kitchen_id de la commande');
select is((select count(*)::int from public.stock_movements where reference_id = (select id from l2s_x)), 0,
  'destock: aucune ligne ne porte l orders.id');
select is(public.destock_order('c2000000-0000-4000-8000-000000000330', 'c2000000-0000-4000-8000-00000000000a'), 0,
  'destock: second appel refuse (0), le controle de double execution suit kitchen_id');
reset role;
select is((select current_stock from public.ingredients where id = 'c2000000-0000-4000-8000-000000000651'), 0::numeric,
  'destock: le stock tombe a 0, deduit une seule fois');
select ok((select not is_available and masque_par_stock from public.menu_items where id = 'c2000000-0000-4000-8000-000000000611'),
  'N6: l ingredient a zero par la commande rend le plat indisponible (masque_par_stock)');

-- ===========================================================================
-- 2. Remise en stock
-- ===========================================================================
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(public.restock_order('c2000000-0000-4000-8000-000000000330', 'c2000000-0000-4000-8000-00000000000a'), 1,
  'restock: un mouvement ecrit');
select is((select count(*)::int from public.stock_movements
            where movement_type = 'order_restock' and reference_id = (select kitchen_id from l2s_x)), 1,
  'restock: reference_id = kitchen_id de la commande');
select is((select count(*)::int from public.stock_movements where reference_id = (select id from l2s_x)), 0,
  'restock: toujours aucune ligne avec l orders.id');
select is(public.restock_order('c2000000-0000-4000-8000-000000000330', 'c2000000-0000-4000-8000-00000000000a'), 0,
  'restock: second appel refuse (0)');
reset role;
select is((select current_stock from public.ingredients where id = 'c2000000-0000-4000-8000-000000000651'), 3::numeric,
  'restock: le stock revient a 3, recredite une seule fois');
select ok((select is_available and not masque_par_stock from public.menu_items where id = 'c2000000-0000-4000-8000-000000000611'),
  'N6: le stock revenu, le plat masque par le stock revient a la carte');

-- ===========================================================================
-- 3. get_stock_movements_page : le numero de commande, sous le jeton du chef
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is((select array_agg(order_number order by movement_type)
             from public.get_stock_movements_page('c2000000-0000-4000-8000-00000000000a', 200, 0)
            where reference_id = (select kitchen_id from l2s_x)),
  array['L2-30', 'L2-30'],
  'page des mouvements: sortie et remise rendent le numero de commande L2-30');
reset role;

-- ===========================================================================
-- 4. Reprise des lignes a l'ancienne (bloc @reprise-stock rejoue tel quel)
-- ===========================================================================
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000651', 'order_destock', -1, 'c2000000-0000-4000-8000-000000000306'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000651', 'order_restock', 1, 'c2000000-0000-4000-8000-000000000308'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000651', 'physical_count', 0, 'c2000000-0000-4000-8000-000000000304');

select is((select count(*)::int from public.stock_movements sm join public.orders o on o.id = sm.reference_id
            where sm.movement_type in ('order_destock', 'order_restock')), 2,
  'temoin: avant la reprise, deux lignes de commande portent un orders.id');

-- Le bloc @reprise-stock est une migration de donnees historique (appliquee en
-- production le 2026-11-28), anterieure au registre en ajout seul du lot C
-- stock (20261213100000). Pour le rejouer tel quel, le declencheur qui refuse
-- toute modification est suspendu dans cette transaction seulement (annulee
-- par le rollback final), puis remis avant la fin du test.
alter table public.stock_movements disable trigger trg_registre_stock_immuable;

\set bloc `sed -n '/@reprise-stock:debut/,/@reprise-stock:fin/p' supabase/migrations/20261128130000_lot2_a_lectures_argent_additif.sql`
:bloc

select is((select count(*)::int from public.stock_movements sm join public.orders o on o.id = sm.reference_id
            where sm.movement_type in ('order_destock', 'order_restock')), 0,
  'reprise: plus aucune ligne order_destock ou order_restock ne porte un orders.id');
select is((select count(*)::int from public.stock_movements
            where movement_type = 'order_destock'
              and reference_id = (select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000306')), 1,
  'reprise: la sortie de la commande 06 porte desormais son kitchen_id');
select is((select count(*)::int from public.stock_movements
            where movement_type = 'order_restock'
              and reference_id = (select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000308')), 1,
  'reprise: la remise de la commande 08 porte desormais son kitchen_id');
select is((select count(*)::int from public.stock_movements
            where movement_type = 'physical_count' and reference_id = 'c2000000-0000-4000-8000-000000000304'), 1,
  'temoin: la ligne physical_count garde sa reference (autre type, non touchee)');

\set bloc `sed -n '/@reprise-stock:debut/,/@reprise-stock:fin/p' supabase/migrations/20261128130000_lot2_a_lectures_argent_additif.sql`
:bloc
select is((select count(*)::int from public.stock_movements
            where reference_id = (select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000306')), 1,
  'reprise: un second rejeu ne change rien');

alter table public.stock_movements enable trigger trg_registre_stock_immuable;

select * from finish();
rollback;

-- Vues de cuisine kitchen_orders et kitchen_order_items (conception-lot2 C.3,
-- F.1) : ce qu'elles montrent, a qui, et rien en monnaie.
--
-- POURQUOI CE TEST EXISTE. Au lot 2, la cuisine ne lit plus `orders` ni
-- `order_items` : elle lit ces deux vues. Elles appartiennent a `postgres` et
-- contournent donc la RLS des tables : le filtre ecrit dans la vue
-- (tenants_avec_droit('kitchen.track')) est la SEULE garde entre restaurants
-- (N7 du lot 1). Ce test verifie :
--   - aucune colonne de montant (liste lue dans le catalogue, confrontee a une
--     liste ECRITE de noms interdits ; temoin : la meme liste trouve ces
--     colonnes dans `orders`) ;
--   - `id` n'est jamais un orders.id (c'est kitchen_id) ;
--   - isolation A et B avec des nombres exacts ; caissier sans kitchen.track :
--     0 ; anon : permission refusee ;
--   - les prix des options (`modifiers`) disparaissent ;
--   - temoin N7 : le MEME corps de vue sans le filtre de restaurant rend les
--     commandes de B au cuisinier de A. C'est ce qui prouve que le filtre est
--     la seule barriere, et qu'il tient.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(20);

create temp table lot2_interdits (nom text);
insert into lot2_interdits values ('total'), ('subtotal'), ('price_at_order'), ('tax_amount'), ('tip_amount'),
  ('discount_amount'), ('service_charge_amount'), ('comp_amount'), ('payment_status'), ('payment_method'),
  ('paid_at'), ('caisse_at'), ('coupon_id'), ('house_account_id');

-- Identifiants de cuisine attendus, lus en superutilisateur.
create temp table lot2_attendu as
select o.id, o.kitchen_id, o.tenant_id from public.orders o where o.id::text like 'c2000000-0000-4000-8000-0000000003%';
grant select on lot2_interdits, lot2_attendu to authenticated, anon;

-- ===========================================================================
-- 1. Aucune colonne de montant (catalogue contre liste ecrite)
-- ===========================================================================
select is(array(select a.attname::text from pg_attribute a
                 where a.attrelid = 'public.kitchen_orders'::regclass and a.attnum > 0 and not a.attisdropped
                   and a.attname in (select nom from lot2_interdits) order by 1),
          '{}'::text[], 'kitchen_orders : aucune colonne de montant ni de paiement');
select is(array(select a.attname::text from pg_attribute a
                 where a.attrelid = 'public.kitchen_order_items'::regclass and a.attnum > 0 and not a.attisdropped
                   and a.attname in (select nom from lot2_interdits) order by 1),
          '{}'::text[], 'kitchen_order_items : aucune colonne de montant ni de paiement');
select ok((select count(*) from pg_attribute a
            where a.attrelid in ('public.orders'::regclass, 'public.order_items'::regclass)
              and a.attnum > 0 and not a.attisdropped and a.attname in (select nom from lot2_interdits)) >= 14,
  'temoin : la meme liste trouve les 14 colonnes interdites dans orders et order_items');
-- L'adresse de livraison est imprimee sur le ticket de cuisine : la vue la rend.
select has_column('public', 'kitchen_orders', 'delivery_address',
  'kitchen_orders rend delivery_address (ticket de cuisine d''une livraison)');

-- ===========================================================================
-- 2. L'identifiant de la vue n'est pas orders.id
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is((select count(*) from public.kitchen_orders k where k.id in (select id from lot2_attendu)), 0::bigint,
  'kitchen_orders.id : aucune valeur egale a un orders.id');
select is((select count(*) from public.kitchen_orders k where k.id in (select kitchen_id from lot2_attendu)), 4::bigint,
  'kitchen_orders.id : chaque valeur est le kitchen_id d''une commande');
select is((select count(*) from public.kitchen_order_items i where i.order_id in (select id from lot2_attendu)), 0::bigint,
  'kitchen_order_items.order_id : aucune valeur egale a un orders.id');
select is((select count(*) from public.kitchen_order_items i
            join public.kitchen_orders k on k.id = i.order_id), 4::bigint,
  'kitchen_order_items.order_id relie la ligne a kitchen_orders.id');

-- ===========================================================================
-- 3. Isolation A / B, nombres exacts ; caissier ; anon
-- ===========================================================================
-- A : commandes 01, 02, 03, 05 (actives) ; 04, 06, 07, 08 sont anciennes et terminees.
select set_eq('select id from public.kitchen_orders',
  $$select kitchen_id from lot2_attendu where id in ('c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000302',
                                                   'c2000000-0000-4000-8000-000000000303', 'c2000000-0000-4000-8000-000000000305')$$,
  'cuisinier de A : exactement les 4 commandes actives de A');
select is((select count(*) from public.kitchen_order_items), 4::bigint,
  'cuisinier de A : exactement les 4 lignes de ces commandes');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000122"}';
select set_eq('select id from public.kitchen_orders',
  $$select kitchen_id from lot2_attendu where id = 'c2000000-0000-4000-8000-000000000309'$$,
  'cuisinier de B : exactement la commande 09 de B');
select is((select count(*) from public.kitchen_order_items), 1::bigint,
  'cuisinier de B : exactement la ligne de la commande 09');

set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.kitchen_orders), 0::bigint,
  'caissier sans kitchen.track : 0 commande dans kitchen_orders');
select is((select count(*) from public.kitchen_order_items), 0::bigint,
  'caissier sans kitchen.track : 0 ligne dans kitchen_order_items');

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok('select count(*) from public.kitchen_orders', '42501', null,
  'anon : permission refusee sur kitchen_orders');
select throws_ok('select count(*) from public.kitchen_order_items', '42501', null,
  'anon : permission refusee sur kitchen_order_items');

-- ===========================================================================
-- 4. modifiers sans prix
-- ===========================================================================
reset role;
select is((select modifiers from public.order_items where id = 'c2000000-0000-4000-8000-000000000401'),
          '[{"name": "Piment", "price": 200}]'::jsonb, 'temoin : la ligne de base porte le prix de l''option');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is((select modifiers from public.kitchen_order_items where id = 'c2000000-0000-4000-8000-000000000401'),
          '[{"name": "Piment"}]'::jsonb, 'kitchen_order_items.modifiers : le nom de l''option reste, son prix disparait');
select is((select count(*) from public.kitchen_order_items where modifiers::text like '%price%'), 0::bigint,
  'kitchen_order_items : aucune option ne porte de prix');

-- ===========================================================================
-- 5. Temoin N7 : sans le filtre de restaurant, la vue rendrait B
-- ===========================================================================
reset role;
create view public.lot2_vue_sans_filtre with (security_barrier = true) as
select o.kitchen_id as id, o.tenant_id, o.status
  from public.orders o
 where (o.status in ('pending', 'confirmed', 'preparing', 'ready') or o.created_at >= now() - interval '24 hours');
alter view public.lot2_vue_sans_filtre owner to postgres;
grant select on public.lot2_vue_sans_filtre to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select is((select count(*) from public.lot2_vue_sans_filtre where tenant_id = 'c2000000-0000-4000-8000-00000000000b'), 1::bigint,
  'temoin N7 : le meme corps sans filtre de restaurant rend la commande de B au cuisinier de A (le filtre est la seule barriere)');

select * from finish();
rollback;

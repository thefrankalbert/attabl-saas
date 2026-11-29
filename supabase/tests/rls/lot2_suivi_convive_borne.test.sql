-- get_orders_for_tracking apres L2-B (conception-lot2 C.8, F.1) : les montants
-- ne sont rendus que pour une commande de moins de 24 heures, et un kitchen_id
-- n'ouvre rien.
--
-- POURQUOI CE TEST EXISTE. La fonction est appelable par `anon` : elle sert la
-- page de suivi du convive, qui presente les orders.id gardes dans son
-- navigateur. Un orders.id qui fuit donnait jusqu'ici les montants de la
-- commande pour toujours. Apres L2-B, il ne donne au pire que la journee ; au
-- dela de 24 heures, la commande est rendue (statut, lignes, quantites) mais
-- chaque montant vaut NULL. Et le kitchen_id, que la cuisine connait, ne doit
-- rien rendre du tout.
--
-- TEMOIN. Un temoin "sans L2-B" n'est pas possible dans le meme fichier (L2-B
-- est appliquee a l'inclusion) : le temoin est une commande RECENTE, appelee
-- dans le meme appel que l'ancienne, dont tous les montants sont rendus. Les
-- montants sont tous renseignes et non nuls au depart, pour qu'un NULL ne
-- puisse venir que de la borne.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../appliquer_lot2_b.sql
\ir ../lot2_jeu_commun.sql

select plan(13);

-- 01 : du jour. 06 : d'il y a 2 jours (plus de 24 heures). Tous les montants renseignes.
update public.orders
   set tip_amount = 100, discount_amount = 50, tax_amount = 10, service_charge_amount = 20
 where id in ('c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000306');

create temp table lot2_k as select o.id, o.kitchen_id from public.orders o
 where o.id in ('c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000306');
create temp table lot2_r (r jsonb);
grant select on lot2_k to anon;
grant select, insert on lot2_r to anon;

select ok((select bool_and(created_at < now() - interval '24 hours') from public.orders
            where id = 'c2000000-0000-4000-8000-000000000306'),
  'jeu : la commande 06 a plus de 24 heures');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

-- ===========================================================================
-- 1. kitchen_id : rien
-- ===========================================================================
select is(public.get_orders_for_tracking('c2000000-0000-4000-8000-00000000000a',
            (select array_agg(kitchen_id) from lot2_k)), '[]'::jsonb,
  'kitchen_id (recent et ancien) : la fonction rend []');

-- ===========================================================================
-- 2. Une commande recente et une ancienne, dans le meme appel
-- ===========================================================================
insert into lot2_r
select e from jsonb_array_elements(public.get_orders_for_tracking('c2000000-0000-4000-8000-00000000000a',
         array['c2000000-0000-4000-8000-000000000301', 'c2000000-0000-4000-8000-000000000306']::uuid[])) e;

select is((select count(*) from lot2_r), 2::bigint, 'les deux commandes sont rendues');

-- Recente : tous les montants.
select is((select array[r->>'total', r->>'subtotal', r->>'tip_amount', r->>'discount_amount',
                        r->>'tax_amount', r->>'service_charge_amount']
             from lot2_r where r->>'id' = 'c2000000-0000-4000-8000-000000000301'),
          array['1000', '1000', '100', '50', '10', '20'],
  'temoin, commande recente : total, sous-total, pourboire, remise, taxe, service rendus');
select is((select r->'order_items'->0->>'price_at_order' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000301'), '1000',
  'temoin, commande recente : price_at_order rendu');

-- Ancienne : la commande, mais aucun montant.
select ok((select r ? 'total' and r ? 'tip_amount' from lot2_r where r->>'id' = 'c2000000-0000-4000-8000-000000000306'),
  'commande ancienne : les cles de montant existent toujours (le client lit un NULL, pas une cle absente)');
select is((select array[r->>'total', r->>'subtotal', r->>'tip_amount', r->>'discount_amount',
                        r->>'tax_amount', r->>'service_charge_amount']
             from lot2_r where r->>'id' = 'c2000000-0000-4000-8000-000000000306'),
          array[null, null, null, null, null, null]::text[],
  'commande ancienne : total, sous-total, pourboire, remise, taxe, service sont NULL');
select is((select r->'order_items'->0->>'price_at_order' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000306'), null,
  'commande ancienne : price_at_order est NULL');
-- Les options portent un prix elles aussi (ecart E5 : plus strict que C.8).
select is((select r->'order_items'->0->'modifiers' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000306'), '[{"name": "Piment"}]'::jsonb,
  'commande ancienne : les options gardent leur libelle et perdent leur prix');
select is((select r->'order_items'->0->'modifiers' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000301'), '[{"name": "Piment", "price": 200}]'::jsonb,
  'temoin, commande recente : les options gardent leur prix');
select is((select r->'order_items'->0->>'quantity' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000306'), '1',
  'commande ancienne : la quantite de la ligne reste rendue');
select is((select r->'order_items'->0->>'item_name' from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000306'), 'Plat',
  'commande ancienne : le nom du plat reste rendu');
select is((select r->>'status' || ' ' || (r->>'order_number') from lot2_r
            where r->>'id' = 'c2000000-0000-4000-8000-000000000306'), 'delivered L2-6',
  'commande ancienne : statut et numero restent rendus');
select * from finish();
rollback;

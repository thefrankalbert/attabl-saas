-- order_items.order_kitchen_id suit toujours la commande (conception-lot2 C.3,
-- N11, F.1), et aucun membre ne reecrit les identifiants de cuisine.
--
-- POURQUOI CE TEST EXISTE. La vue kitchen_order_items relie une ligne a sa
-- commande par order_kitchen_id. Avant L2-A, le declencheur
-- set_order_item_tenant_id ne lisait la commande que si tenant_id manquait :
-- une ligne inseree AVEC son tenant_id (cas de la caisse et de l'API) aurait
-- recu un order_kitchen_id nul et disparu de l'ecran cuisine (N11). Et un
-- membre qui reecrirait kitchen_id ou order_kitchen_id par l'API directe
-- casserait le lien des lignes, du stock et des rappels.
--
-- Cas : ligne inseree avec puis sans tenant_id ; ligne deplacee vers une autre
-- commande ; un proprietaire (tous les droits) tente de reecrire
-- order_kitchen_id puis orders.kitchen_id : la valeur est gardee, alors que
-- l'autre colonne de la MEME requete change (temoin : la requete a bien ete
-- appliquee, seul l'identifiant est protege).
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(9);

create temp table lot2_k as select o.id, o.kitchen_id from public.orders o
 where o.id::text like 'c2000000-0000-4000-8000-0000000003%';
grant select on lot2_k to authenticated;

-- ===========================================================================
-- 1. Insertion avec et sans tenant_id
-- ===========================================================================
insert into public.order_items (id, order_id, tenant_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000451', 'c2000000-0000-4000-8000-000000000301',
        'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Avec tenant');
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000452', 'c2000000-0000-4000-8000-000000000301',
        'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Sans tenant');

select is((select order_kitchen_id from public.order_items where id = 'c2000000-0000-4000-8000-000000000451'),
          (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301'),
  'N11 : une ligne inseree AVEC son tenant_id recoit l''order_kitchen_id de sa commande');
select is((select order_kitchen_id from public.order_items where id = 'c2000000-0000-4000-8000-000000000452'),
          (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301'),
  'une ligne inseree SANS tenant_id recoit l''order_kitchen_id de sa commande');
select is((select tenant_id from public.order_items where id = 'c2000000-0000-4000-8000-000000000452'),
          'c2000000-0000-4000-8000-00000000000a'::uuid,
  'une ligne inseree sans tenant_id recoit aussi le tenant_id de sa commande');

-- Deplacee vers une autre commande, la ligne suit.
update public.order_items set order_id = 'c2000000-0000-4000-8000-000000000302'
 where id = 'c2000000-0000-4000-8000-000000000452';
select is((select order_kitchen_id from public.order_items where id = 'c2000000-0000-4000-8000-000000000452'),
          (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000302'),
  'une ligne deplacee vers une autre commande prend l''order_kitchen_id de la nouvelle');

-- ===========================================================================
-- 2. Un membre ne reecrit ni order_kitchen_id ni orders.kitchen_id
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
update public.order_items set order_kitchen_id = gen_random_uuid(), customer_notes = 'proprietaire'
 where id = 'c2000000-0000-4000-8000-000000000451';
update public.orders set kitchen_id = gen_random_uuid(), notes = 'proprietaire'
 where id = 'c2000000-0000-4000-8000-000000000303';
reset role;

select is((select customer_notes from public.order_items where id = 'c2000000-0000-4000-8000-000000000451'), 'proprietaire',
  'temoin : la requete du proprietaire sur la ligne a bien ete appliquee (customer_notes change)');
select is((select order_kitchen_id from public.order_items where id = 'c2000000-0000-4000-8000-000000000451'),
          (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301'),
  'un membre ne reecrit pas order_items.order_kitchen_id (valeur gardee)');
select is((select notes from public.orders where id = 'c2000000-0000-4000-8000-000000000303'), 'proprietaire',
  'temoin : la requete du proprietaire sur la commande a bien ete appliquee (notes change)');
select is((select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000303'),
          (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000303'),
  'un membre ne reecrit pas orders.kitchen_id (valeur gardee)');
select is((select count(*) from public.order_items oi join public.orders o on o.id = oi.order_id
            where oi.order_kitchen_id is distinct from o.kitchen_id), 0::bigint,
  'toutes les lignes portent l''order_kitchen_id de leur commande');

select * from finish();
rollback;

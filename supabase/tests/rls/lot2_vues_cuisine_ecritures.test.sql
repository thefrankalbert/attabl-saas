-- Les gestes de cuisine passent PAR LES VUES (conception-lot2 C.3, releve H1,
-- F.1), et les gardes de la table tiennent toujours.
--
-- POURQUOI CE TEST EXISTE. Apres L2-B, l'ecran cuisine n'ecrit plus dans
-- `orders` et `order_items` : il ecrit dans kitchen_orders et
-- kitchen_order_items, vues modifiables. Si une seule des six ecritures du
-- releve H1 echouait, le bouton "Termine" (ou "Envoyer le service") casserait
-- en service (H1). Ce test fait chaque ecriture sous le jeton d'un cuisinier et
-- RELIT la table de base en superutilisateur (un UPDATE refuse par la RLS ou
-- par le filtre d'une vue ne leve aucune erreur : il touche 0 ligne).
--
-- Refus prouves :
--   - `cancelled` : refuse par la garde d'argent refuser_argent_sans_orders_pay,
--     qui ne joue QUE pour current_user = authenticated/anon. Temoin : la meme
--     ecriture par la vue en superutilisateur passe. Les declencheurs de garde
--     voient donc bien `authenticated` a travers la vue (E.0 point 2) ;
--   - colonne non accordee (notes, id, quantity) : 42501 ;
--   - serveur sans kitchen.track : rien ne bouge (filtre de la vue) ;
--   - formule sans ecran cuisine (starter, hors essai) : enforce_kds_entitlement
--     refuse item_status et held (23514). Le statut de la COMMANDE n'est pas
--     garde par la formule en base (garder_statut_cuisine ne regarde que le
--     droit kitchen.track) : le test constate ce qui est en place.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(21);

-- Restaurant C, formule starter hors essai, un cuisinier et une commande.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('c2000000-0000-4000-8000-000000000131', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'lot2-31@test.local', 'x', now(), now());
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, trial_ends_at)
values ('c2000000-0000-4000-8000-00000000000c', 'lot2-c', 'Lot2 C', true, 'starter', 'active', null);
insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active)
values ('c2000000-0000-4000-8000-000000000231', 'c2000000-0000-4000-8000-00000000000c',
        'c2000000-0000-4000-8000-000000000131', 'lot2-31@test.local', 'Cuisinier C', array['cook'], true);
insert into public.categories (id, tenant_id, name)
values ('c2000000-0000-4000-8000-000000000603', 'c2000000-0000-4000-8000-00000000000c', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price)
values ('c2000000-0000-4000-8000-000000000613', 'c2000000-0000-4000-8000-00000000000c',
        'c2000000-0000-4000-8000-000000000603', 'Alloco', 1000);
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000331', 'c2000000-0000-4000-8000-00000000000c', 'L2-C1', 1000, 1000, 'pending', 'pending');
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000431', 'c2000000-0000-4000-8000-000000000331',
        'c2000000-0000-4000-8000-000000000613', 1, 1000, 'Alloco');

create temp table lot2_k as
select o.id, o.kitchen_id from public.orders o
 where o.id::text like 'c2000000-0000-4000-8000-0000000003%';
grant select on lot2_k to authenticated;
create temp table lot2_avant as
select item_status from public.order_items where id = 'c2000000-0000-4000-8000-000000000405';

-- ===========================================================================
-- 1. Les six ecritures du releve H1, par les vues, sous le jeton du cuisinier
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
update public.kitchen_orders set status = 'preparing'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), 'preparing',
  'H1 1/6 : statut preparing pose par kitchen_orders');

set local role authenticated;
update public.kitchen_orders set status = 'ready'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), 'ready',
  'H1 2/6 : statut ready pose par kitchen_orders');
select isnt((select ready_at from public.orders where id = 'c2000000-0000-4000-8000-000000000301'), null,
  'H1 : ready_at pose par le declencheur de la table, a travers la vue');

set local role authenticated;
update public.kitchen_orders set status = 'delivered', served_at = now()
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000301');
reset role;
select ok((select status = 'delivered' and served_at is not null from public.orders
            where id = 'c2000000-0000-4000-8000-000000000301'),
  'H1 3/6 : bouton Termine, statut delivered ET served_at poses par kitchen_orders');

set local role authenticated;
update public.kitchen_order_items set item_status = 'preparing'
 where id = 'c2000000-0000-4000-8000-000000000402'
   and order_id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000302');
reset role;
select is((select item_status from public.order_items where id = 'c2000000-0000-4000-8000-000000000402'), 'preparing',
  'H1 4/6 : item_status pose par kitchen_order_items');

set local role authenticated;
update public.kitchen_order_items set held = true
 where order_id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000303');
reset role;
select is((select held from public.order_items where id = 'c2000000-0000-4000-8000-000000000403'), true,
  'H1 5/6 : held (retenir le service) pose par kitchen_order_items');

set local role authenticated;
update public.kitchen_order_items set held = false, fired_at = now()
 where order_id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000303');
reset role;
select ok((select held = false and fired_at is not null from public.order_items
            where id = 'c2000000-0000-4000-8000-000000000403'),
  'H1 6/6 : envoyer le service, held faux ET fired_at poses par kitchen_order_items');

-- ===========================================================================
-- 2. cancelled : la garde d'argent joue a travers la vue
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select throws_ok(
  $$update public.kitchen_orders set status = 'cancelled'
     where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000302')$$,
  '42501', null, 'cancelled par la vue : refuse au cuisinier (garde d''argent, 42501)');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), 'pending',
  'cancelled refuse : la commande 02 est restee pending');
-- Temoin : la garde ne joue que pour authenticated. La meme ecriture par la
-- vue, en superutilisateur (memes revendications), passe.
update public.kitchen_orders set status = 'cancelled'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000302');
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), 'cancelled',
  'temoin : la meme annulation par la vue en superutilisateur passe (la garde a vu current_user = authenticated)');

-- ===========================================================================
-- 3. Colonnes non accordees : 42501
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select throws_ok(
  $$update public.kitchen_orders set notes = 'cuisinier'
     where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000303')$$,
  '42501', null, 'kitchen_orders.notes : colonne non accordee, 42501');
select throws_ok(
  $$update public.kitchen_orders set id = gen_random_uuid()
     where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000303')$$,
  '42501', null, 'kitchen_orders.id : colonne non accordee, 42501');
select throws_ok(
  $$update public.kitchen_order_items set quantity = 5 where id = 'c2000000-0000-4000-8000-000000000403'$$,
  '42501', null, 'kitchen_order_items.quantity : colonne non accordee, 42501');
select throws_ok(
  $$insert into public.kitchen_orders (tenant_id, status) values ('c2000000-0000-4000-8000-00000000000a', 'pending')$$,
  '42501', null, 'kitchen_orders : aucune insertion permise');

-- ===========================================================================
-- 4. Serveur sans kitchen.track : rien ne bouge
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
update public.kitchen_orders set status = 'preparing'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000305');
update public.kitchen_order_items set item_status = 'ready'
 where id = 'c2000000-0000-4000-8000-000000000405';
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000305'), 'pending',
  'serveur sans kitchen.track : le statut de la commande 05 est reste pending');
select is((select item_status from public.order_items where id = 'c2000000-0000-4000-8000-000000000405'),
          (select item_status from lot2_avant),
  'serveur sans kitchen.track : la ligne de la commande 05 n''a pas change');
-- Temoin : le cuisinier, lui, fait bouger la meme commande.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
update public.kitchen_orders set status = 'preparing'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000305');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000305'), 'preparing',
  'temoin : la meme ecriture par le cuisinier fait passer la commande 05 a preparing');

-- ===========================================================================
-- 5. Formule sans ecran cuisine (starter, hors essai)
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000131"}';
select is((select count(*) from public.kitchen_order_items), 1::bigint,
  'starter : le cuisinier de C voit sa ligne (le refus qui suit vient de la formule, pas du filtre)');
select throws_ok(
  $$update public.kitchen_order_items set item_status = 'preparing' where id = 'c2000000-0000-4000-8000-000000000431'$$,
  '23514', 'Kitchen display requires the Pro plan or higher',
  'starter : item_status refuse par enforce_kds_entitlement');
select throws_ok(
  $$update public.kitchen_order_items set held = true where id = 'c2000000-0000-4000-8000-000000000431'$$,
  '23514', 'Kitchen display requires the Pro plan or higher',
  'starter : held refuse par enforce_kds_entitlement');
-- Constat : le statut de la commande n'est pas garde par la formule en base.
update public.kitchen_orders set status = 'preparing'
 where id = (select kitchen_id from lot2_k where id = 'c2000000-0000-4000-8000-000000000331');
reset role;
select is((select status from public.orders where id = 'c2000000-0000-4000-8000-000000000331'), 'preparing',
  'starter : le statut de la COMMANDE passe (aucune garde de formule sur orders.status en base, constat)');

select * from finish();
rollback;

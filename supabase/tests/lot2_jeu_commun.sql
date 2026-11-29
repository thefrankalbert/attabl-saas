-- Jeu commun des tests `lot2_*` (conception-lot2 F.1). Inclus par
-- `\ir ../lot2_jeu_commun.sql` juste apres `begin;` (et apres
-- appliquer_lot2_b.sql quand le test porte sur L2-B), en superutilisateur.
--
-- Identifiants : c2000000-0000-4000-8000-0000000TTTNN
--   TTT = 001 compte de connexion (auth.users)      002 ligne de membre (admin_users)
--         003 commande   004 ligne de commande      005 paiement
--   restaurants : ...00000000000a (A) et ...00000000000b (B), formule business.
--
-- Membres de A (NN) : 01 owner, 02 manager, 03 chef, 04 cook, 05 production,
--   06 cashier, 07 reception, 08 sales, 09 bartender, 10 crew,
--   11 waiter S1, 12 waiter S2.   Membres de B : 21 owner, 22 cook, 23 cashier.
--
-- Commandes (toutes a 1 000, une ligne chacune) :
--   01 a S1, du jour, non soldee            05 a S2, du jour, sur la table T1 (affectee a S1)
--   02 a S2, du jour, non soldee            06 a S2, d'il y a 2 jours, SOLDEE (payee il y a 2 jours)
--   03 sans serveur, du jour                07 a S2, d'il y a 2 jours, servie, NON soldee
--   04 sans serveur, d'il y a 3 jours,      08 a S1, d'il y a 10 jours, soldee
--      soldee                               09 du restaurant B, du jour
-- Paiements :
--   01 sur 01, du jour, saisi par le caissier (06)
--   02 sur 06, il y a 2 jours, saisi par le caissier (06)
--   03 sur 08, il y a 10 jours, saisi par S1 (11)
--   04 sur 06, il y a 2 jours, saisi par la reception (07) : "paiement ancien d'un collegue"
--   05 sur 09 (restaurant B)
-- Aussi : une ardoise par restaurant, une remise utilisee sur 06, une note sur 01
-- et sur 06, une sortie de stock de la commande 01.
--
-- "Du jour" = now(). "Il y a N jours" = debut de la journee de service - N jours :
-- la table temporaire lot2_ref(debut) porte ce debut (fuseau et heure par defaut).

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('c2000000-0000-4000-8000-0000000001' || lpad(g::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'lot2-' || g || '@test.local', 'x', now(), now()
  from unnest(array[1,2,3,4,5,6,7,8,9,10,11,12,21,22,23]) g;

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status) values
  ('c2000000-0000-4000-8000-00000000000a', 'lot2-a', 'Lot2 A', true, 'business', 'active'),
  ('c2000000-0000-4000-8000-00000000000b', 'lot2-b', 'Lot2 B', true, 'business', 'active');

insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active)
select ('c2000000-0000-4000-8000-0000000002' || lpad(x.n::text, 2, '0'))::uuid,
       ('c2000000-0000-4000-8000-00000000000' || x.t)::uuid,
       ('c2000000-0000-4000-8000-0000000001' || lpad(x.n::text, 2, '0'))::uuid,
       'lot2-' || x.n || '@test.local', 'Membre ' || x.n, array[x.poste], true
  from (values (1,'a','owner'), (2,'a','manager'), (3,'a','chef'), (4,'a','cook'), (5,'a','production'),
               (6,'a','cashier'), (7,'a','reception'), (8,'a','sales'), (9,'a','bartender'), (10,'a','crew'),
               (11,'a','waiter'), (12,'a','waiter'),
               (21,'b','owner'), (22,'b','cook'), (23,'b','cashier')) as x(n, t, poste);

create temp table lot2_ref on commit drop as
select (date_trunc('day', (now() at time zone 'Africa/Douala') - interval '6 hours') + interval '6 hours')
         at time zone 'Africa/Douala' as debut;
grant select on lot2_ref to anon, authenticated, service_role;

insert into public.categories (id, tenant_id, name) values
  ('c2000000-0000-4000-8000-000000000601', 'c2000000-0000-4000-8000-00000000000a', 'Plats'),
  ('c2000000-0000-4000-8000-000000000602', 'c2000000-0000-4000-8000-00000000000b', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price) values
  ('c2000000-0000-4000-8000-000000000611', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000601', 'Riz gras', 1000),
  ('c2000000-0000-4000-8000-000000000612', 'c2000000-0000-4000-8000-00000000000b', 'c2000000-0000-4000-8000-000000000602', 'Poulet', 1000);
insert into public.venues (id, tenant_id, slug, name, is_active)
values ('c2000000-0000-4000-8000-000000000621', 'c2000000-0000-4000-8000-00000000000a', 'salle', 'Salle', true);
insert into public.zones (id, venue_id, tenant_id, name, prefix)
values ('c2000000-0000-4000-8000-000000000622', 'c2000000-0000-4000-8000-000000000621', 'c2000000-0000-4000-8000-00000000000a', 'Terrasse', 'T');
insert into public.tables (id, zone_id, tenant_id, table_number, display_name)
values ('c2000000-0000-4000-8000-000000000623', 'c2000000-0000-4000-8000-000000000622', 'c2000000-0000-4000-8000-00000000000a', 'T1', 'T1');
insert into public.table_assignments (tenant_id, table_id, server_id)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000623', 'c2000000-0000-4000-8000-000000000211');

insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, table_id, created_at)
select ('c2000000-0000-4000-8000-0000000003' || lpad(x.n::text, 2, '0'))::uuid,
       ('c2000000-0000-4000-8000-00000000000' || x.t)::uuid,
       'L2-' || x.n, 1000, 1000, x.statut, x.paiement,
       case when x.paiement = 'paid' then (select debut from lot2_ref) - make_interval(days => x.age) + interval '1 hour' end,
       case when x.serveur is not null then ('c2000000-0000-4000-8000-0000000002' || x.serveur)::uuid end,
       case when x.n = 5 then 'c2000000-0000-4000-8000-000000000623'::uuid end,
       case when x.age = 0 then now() else (select debut from lot2_ref) - make_interval(days => x.age) end
  from (values (1,'a','pending','pending','11',0), (2,'a','pending','pending','12',0), (3,'a','pending','pending',null,0),
               (4,'a','delivered','paid',null,3), (5,'a','pending','pending','12',0),
               (6,'a','delivered','paid','12',2), (7,'a','delivered','pending','12',2),
               (8,'a','delivered','paid','11',10), (9,'b','pending','pending',null,0)) as x(n, t, statut, paiement, serveur, age);

insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name, modifiers, created_at)
select ('c2000000-0000-4000-8000-0000000004' || right(o.id::text, 2))::uuid, o.id,
       case when o.tenant_id = 'c2000000-0000-4000-8000-00000000000a' then 'c2000000-0000-4000-8000-000000000611'::uuid
            else 'c2000000-0000-4000-8000-000000000612'::uuid end,
       1, 1000, 'Plat', '[{"name": "Piment", "price": 200}]'::jsonb, o.created_at
  from public.orders o where o.id::text like 'c2000000-0000-4000-8000-0000000003%';

insert into public.payments (id, tenant_id, order_id, amount, method, status, created_by, created_at) values
  ('c2000000-0000-4000-8000-000000000501', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', 400, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', now()),
  ('c2000000-0000-4000-8000-000000000502', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000306', 600, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000206', (select debut from lot2_ref) - interval '2 days' + interval '1 hour'),
  ('c2000000-0000-4000-8000-000000000503', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000308', 1000, 'card', 'completed', 'c2000000-0000-4000-8000-000000000211', (select debut from lot2_ref) - interval '10 days' + interval '1 hour'),
  ('c2000000-0000-4000-8000-000000000504', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000306', 400, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000207', (select debut from lot2_ref) - interval '2 days' + interval '1 hour'),
  ('c2000000-0000-4000-8000-000000000505', 'c2000000-0000-4000-8000-00000000000b', 'c2000000-0000-4000-8000-000000000309', 1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000223', now());

insert into public.house_accounts (id, tenant_id, name) values
  ('c2000000-0000-4000-8000-000000000631', 'c2000000-0000-4000-8000-00000000000a', 'Ardoise A'),
  ('c2000000-0000-4000-8000-000000000632', 'c2000000-0000-4000-8000-00000000000b', 'Ardoise B');
insert into public.coupons (id, tenant_id, code, discount_type, discount_value)
values ('c2000000-0000-4000-8000-000000000641', 'c2000000-0000-4000-8000-00000000000a', 'LOT2', 'fixed', 100);
insert into public.coupon_redemptions (tenant_id, coupon_id, order_id, discount_amount)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000641', 'c2000000-0000-4000-8000-000000000306', 100);
insert into public.order_notes (tenant_id, order_id, note) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000301', 'sans piment'),
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000306', 'client presse');
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
values ('c2000000-0000-4000-8000-000000000651', 'c2000000-0000-4000-8000-00000000000a', 'Riz', 'kg', 10);
insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000611', 'c2000000-0000-4000-8000-000000000651', 1);
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id)
values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000651', 'order_destock', -1,
        (select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000301'));

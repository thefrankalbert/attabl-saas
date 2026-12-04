-- Lot "commandes et argent" (audit 2026-12-03) : validation des commandes QR
-- (D5), offert annulable (D9), creation de commande (3.10 : numero dans la
-- transaction, par journee de service, total verifie). Temoin positif ET
-- negatif pour chaque regle.
begin;
\i supabase/tests/appliquer_total_verifie.sql
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('d1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'serveur-qr@test.local', 'x', now(), now()),
  ('d1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'chef-qr@test.local', 'x', now(), now()),
  ('d1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'gerant-qr@test.local', 'x', now(), now()),
  ('d1000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'caissier-qr@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status,
                            currency, timezone, service_day_start_hour)
values ('d2000000-0000-4000-8000-00000000000a', 'qr-a', 'QR A', true, 'pro', 'active', 'XOF', 'Etc/GMT+12', 0),
       ('d2000000-0000-4000-8000-00000000000b', 'qr-b', 'QR B', true, 'pro', 'active', 'EUR', 'Etc/GMT-12', 0);

insert into public.admin_users (id, tenant_id, user_id, email, role, is_active)
values ('d3000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a',
        'd1000000-0000-4000-8000-000000000001', 'serveur-qr@test.local', 'waiter', true),
       ('d3000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-00000000000a',
        'd1000000-0000-4000-8000-000000000002', 'chef-qr@test.local', 'chef', true),
       ('d3000000-0000-4000-8000-000000000003', 'd2000000-0000-4000-8000-00000000000a',
        'd1000000-0000-4000-8000-000000000003', 'gerant-qr@test.local', 'manager', true),
       ('d3000000-0000-4000-8000-000000000004', 'd2000000-0000-4000-8000-00000000000a',
        'd1000000-0000-4000-8000-000000000004', 'caissier-qr@test.local', 'cashier', true);

insert into public.categories (id, tenant_id, name)
values ('d4000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a', 'Plats'),
       ('d4000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-00000000000b', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price)
values ('d5000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a',
        'd4000000-0000-4000-8000-000000000001', 'Poulet', 1000),
       ('d5000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-00000000000b',
        'd4000000-0000-4000-8000-000000000002', 'Steak', 12.5);

-- ---------------------------------------------------------------------------
-- 3.10 : creation, numero dans la transaction, total verifie
-- ---------------------------------------------------------------------------
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

-- (1000 + option 250) x 2 = 2500 ; remise 100 ; taxe 50 -> 2450.
select set_config('qr.a1', public.create_order_with_items(
  p_tenant_id => 'd2000000-0000-4000-8000-00000000000a', p_order_number => null,
  p_total => 2450, p_subtotal => 2500, p_discount_amount => 100, p_tax_amount => 50,
  p_display_currency => 'XOF', p_service_type => 'takeaway', p_awaiting_validation => true,
  p_items => '[{"menu_item_id":"d5000000-0000-4000-8000-000000000001","item_name":"Poulet","quantity":2,"price_at_order":1000,"modifiers":[{"name":"Sauce","price":250}]}]'::jsonb
)->>'orderId', true);

select throws_ok(
  $$ select public.create_order_with_items(
       p_tenant_id => 'd2000000-0000-4000-8000-00000000000a', p_order_number => null,
       p_total => 999, p_display_currency => 'XOF', p_service_type => 'takeaway',
       p_items => '[{"menu_item_id":"d5000000-0000-4000-8000-000000000001","item_name":"Poulet","quantity":1,"price_at_order":1000}]'::jsonb) $$,
  '23514', 'Total de commande incoherent avec ses lignes',
  'temoin negatif: un total qui ne correspond pas aux lignes est refuse');

-- Echec APRES l'attribution du numero (article inconnu) : le compteur est
-- annule avec la transaction.
select throws_ok(
  $$ select public.create_order_with_items(
       p_tenant_id => 'd2000000-0000-4000-8000-00000000000a', p_order_number => null,
       p_total => 1000, p_display_currency => 'XOF', p_service_type => 'takeaway',
       p_items => '[{"menu_item_id":"d5000000-0000-4000-8000-0000000000ff","item_name":"Inconnu","quantity":1,"price_at_order":1000}]'::jsonb) $$,
  '23503', null, 'creation en echec apres la numerotation');

select set_config('qr.a2', public.create_order_with_items(
  p_tenant_id => 'd2000000-0000-4000-8000-00000000000a', p_order_number => null,
  p_total => 1000, p_display_currency => 'XOF', p_service_type => 'takeaway',
  p_items => '[{"menu_item_id":"d5000000-0000-4000-8000-000000000001","item_name":"Poulet","quantity":1,"price_at_order":1000}]'::jsonb
)->>'orderId', true);

-- EUR : option 1,50 -> 150 centimes ; (1250 + 150) x 1 = 1400.
select set_config('qr.b1', public.create_order_with_items(
  p_tenant_id => 'd2000000-0000-4000-8000-00000000000b', p_order_number => null,
  p_total => 1400, p_display_currency => 'EUR', p_service_type => 'takeaway',
  p_items => '[{"menu_item_id":"d5000000-0000-4000-8000-000000000002","item_name":"Steak","quantity":1,"price_at_order":1250,"modifiers":[{"name":"Frites","price":1.5}]}]'::jsonb
)->>'orderId', true);
reset role;

select is((select total from public.orders where id = current_setting('qr.a1')::uuid), 2450::bigint,
  'temoin positif: total coherent (options converties en unites mineures) accepte');
select is((select total from public.orders where id = current_setting('qr.b1')::uuid), 1400::bigint,
  'EUR: option en unites majeures convertie a 2 decimales');

select is(
  (select order_number from public.orders where id = current_setting('qr.a1')::uuid),
  'CMD-' || to_char((private.debut_journee_service('d2000000-0000-4000-8000-00000000000a', now())
                     at time zone 'Etc/GMT+12')::date, 'YYYYMMDD') || '-001',
  'numero attribue en base, date = journee de service locale du restaurant');
select is(
  right((select order_number from public.orders where id = current_setting('qr.a2')::uuid), 3),
  '002', 'aucun trou: la creation en echec n a pas consomme de numero');
select isnt(
  substr((select order_number from public.orders where id = current_setting('qr.a1')::uuid), 5, 8),
  substr((select order_number from public.orders where id = current_setting('qr.b1')::uuid), 5, 8),
  'temoin negatif du jour UTC: UTC-12 et UTC+12 ont deux dates de service differentes');
select is((select order_number from public.orders where id = current_setting('qr.a1')::uuid)
          ~ '^CMD-[0-9]{8}-[0-9]{3}$', true, 'format de numero inchange');

-- ---------------------------------------------------------------------------
-- D5 : commande a valider, invisible de la cuisine
-- ---------------------------------------------------------------------------
select is((select awaiting_validation from public.orders where id = current_setting('qr.a1')::uuid),
  true, 'la commande nait a valider');

select set_config('qr.k1', (select kitchen_id::text from public.orders where id = current_setting('qr.a1')::uuid), true);
select set_config('qr.k2', (select kitchen_id::text from public.orders where id = current_setting('qr.a2')::uuid), true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.kitchen_orders where id = current_setting('qr.k1')::uuid),
  0, 'la cuisine ne voit pas une commande a valider');
select is((select count(*)::int from public.kitchen_order_items where order_id = current_setting('qr.k1')::uuid),
  0, 'ni ses lignes');
select is((select count(*)::int from public.kitchen_orders where id = current_setting('qr.k2')::uuid),
  1, 'temoin: la cuisine voit une commande normale');

select throws_ok(
  $$ select public.validate_qr_order(current_setting('qr.a1')::uuid, 'd2000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'temoin negatif: un chef (sans orders.take) ne valide pas');

set local request.jwt.claims = '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.validate_qr_order(current_setting('qr.a1')::uuid, 'd2000000-0000-4000-8000-00000000000b') $$,
  '42501', null, 'tenant jamais cru: le serveur de A ne valide pas au nom de B');
select is(public.validate_qr_order(current_setting('qr.a1')::uuid, 'd2000000-0000-4000-8000-00000000000a'),
  true, 'temoin positif: le serveur valide');
select is(public.validate_qr_order(current_setting('qr.a1')::uuid, 'd2000000-0000-4000-8000-00000000000a'),
  false, 'double appui: deja validee');

set local request.jwt.claims = '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.kitchen_orders where id = current_setting('qr.k1')::uuid),
  1, 'apres validation, la cuisine la recoit');
reset role;

-- ---------------------------------------------------------------------------
-- D9 : offert annulable pendant la journee de service
-- ---------------------------------------------------------------------------
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           is_comp, comp_reason, comp_amount, comped_at)
values
  ('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a',
   'QR-C1', 5000, 5000, 'served', 'comp', true, 'Erreur de table', 5000, now()),
  ('d6000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-00000000000a',
   'QR-C2', 5000, 5000, 'served', 'comp', true, 'Anniversaire', 5000,
   private.debut_journee_service('d2000000-0000-4000-8000-00000000000a', now()) - interval '1 hour');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-4000-8000-000000000004","role":"authenticated"}';
select throws_ok(
  $$ select public.cancel_comp('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a', 'Mauvaise table') $$,
  '42501', null, 'temoin negatif: un caissier ne peut pas annuler un offert');

set local request.jwt.claims = '{"sub":"d1000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ select public.cancel_comp('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a', 'no') $$,
  '22023', null, 'motif obligatoire');
select throws_ok(
  $$ select public.cancel_comp('d6000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-00000000000a', 'Trop tard') $$,
  '22023', null, 'temoin negatif: un offert d une journee passee ne s annule plus');
select is(
  (public.cancel_comp('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a', 'Mauvaise table') ->> 'cancelled'),
  'true', 'temoin positif: le gerant annule l offert du jour');
select is(
  (public.cancel_comp('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-00000000000a', 'Mauvaise table') ->> 'cancelled'),
  'false', 'double appui: deja annule');
reset role;

select is((select payment_status || '/' || is_comp::text || '/' || coalesce(comp_reason, '-')
             from public.orders where id = 'd6000000-0000-4000-8000-000000000001'),
  'pending/false/-', 'la commande est de nouveau a encaisser, colonnes de l offert effacees');
select is(
  (select metadata ->> 'reason' || '|' || (old_data ->> 'comp_reason') || '|' || user_id::text
     from public.audit_log where entity_id = 'd6000000-0000-4000-8000-000000000001'),
  'Mauvaise table|Erreur de table|d1000000-0000-4000-8000-000000000003',
  'annulation tracee au journal d audit dans la meme transaction');

select * from finish();
rollback;

-- Lot "commandes et argent" (PR #531) : `destock_order` ne deduit jamais le
-- stock d'une commande annulee (course annulation / destockage differe).
--
-- CE QU'IL PROUVE, sur 1 Riz gras (1 kg de riz) avec 5 kg en stock :
--   - commande annulee : destock rend 0, aucun mouvement, stock inchange ;
--   - temoin : la meme commande non annulee est destockee (1 mouvement, -1 kg).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(5);

update public.ingredients set current_stock = 5 where id = 'c2000000-0000-4000-8000-000000000651';
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000351', 'c2000000-0000-4000-8000-00000000000a', 'LC-51', 1000, 1000, 'cancelled', 'pending'),
       ('c2000000-0000-4000-8000-000000000352', 'c2000000-0000-4000-8000-00000000000a', 'LC-52', 1000, 1000, 'pending', 'pending');
insert into public.order_items (id, order_id, menu_item_id, quantity, price_at_order, item_name)
values ('c2000000-0000-4000-8000-000000000451', 'c2000000-0000-4000-8000-000000000351',
        'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Riz gras'),
       ('c2000000-0000-4000-8000-000000000452', 'c2000000-0000-4000-8000-000000000352',
        'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Riz gras');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(public.destock_order('c2000000-0000-4000-8000-000000000351', 'c2000000-0000-4000-8000-00000000000a'), 0,
  'commande annulee: destock rend 0');
reset role;
select is((select count(*)::int from public.stock_movements sm
            join public.orders o on o.kitchen_id = sm.reference_id
           where o.id = 'c2000000-0000-4000-8000-000000000351'), 0,
  'commande annulee: aucun mouvement de stock');
select is((select current_stock from public.ingredients where id = 'c2000000-0000-4000-8000-000000000651'), 5::numeric,
  'commande annulee: stock inchange');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(public.destock_order('c2000000-0000-4000-8000-000000000352', 'c2000000-0000-4000-8000-00000000000a'), 1,
  'temoin: commande non annulee destockee (un mouvement)');
reset role;
select is((select current_stock from public.ingredients where id = 'c2000000-0000-4000-8000-000000000651'), 4::numeric,
  'temoin: le stock baisse de 1 kg');

select * from finish();
rollback;

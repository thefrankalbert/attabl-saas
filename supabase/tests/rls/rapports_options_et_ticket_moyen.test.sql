-- Rapports de ventes : options payantes (D9) et ticket moyen (D10), migration
-- 20261230090000. Les commandes a options passent par la vraie fonction de
-- creation, qui refuse un total sans les options : pas de double compte possible.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, private;
select plan(28);
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) values
 ('a1000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','g@test.local','x',now(),now());
insert into tenants (id,slug,name,is_active,subscription_plan,subscription_status,currency) values
 ('a2000000-0000-4000-8000-000000000001','g-xof','G',true,'business','active','XOF'),
 ('a2000000-0000-4000-8000-000000000002','g-eur','GE',true,'business','active','EUR');
insert into admin_users (id,tenant_id,user_id,email,postes,is_active) values
 ('a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','g@test.local',array['owner'],true),
 ('a3000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000001','g@test.local',array['owner'],true);
insert into categories (id,tenant_id,name) values ('a4000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Plats'),('a4000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000001','Boissons'),('a4000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','Plats');
insert into menu_items (id,tenant_id,category_id,name,price) values
 ('a5000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','Burger',3000),
 ('a5000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000003','Jus',1000),
 ('a5000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000002','a4000000-0000-4000-8000-000000000002','Pizza',9.5);
insert into ingredients (id,tenant_id,name,unit,cost_per_unit) values ('a6000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Boeuf','kg',5000);
insert into recipes (tenant_id,menu_item_id,ingredient_id,quantity_needed) values ('a2000000-0000-4000-8000-000000000001','a5000000-0000-4000-8000-000000000001','a6000000-0000-4000-8000-000000000001',0.2);
insert into venues (id,tenant_id,name,slug,is_active) values ('a7000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Salle','salle-g',true);
-- Commandes creees par LA VRAIE fonction (elle verifie total = lignes + options).
set local request.jwt.claims = '{"role":"service_role"}';
create temp table cree as select (create_order_with_items(p_tenant_id=>'a2000000-0000-4000-8000-000000000001', p_order_number=>'G-1', p_table_number=>null, p_customer_name=>null, p_customer_phone=>null, p_notes=>null, p_total=>7000,
  p_items=>'[{"menu_item_id":"a5000000-0000-4000-8000-000000000001","item_name":"Burger","quantity":2,"price_at_order":3000,"modifiers":[{"name":"Fromage","price":500}]},{"menu_item_id":"a5000000-0000-4000-8000-000000000002","item_name":"Jus","quantity":1,"price_at_order":1000,"modifiers":[]}]'::jsonb,
  p_service_type=>'takeaway', p_subtotal=>8000, p_discount_amount=>1000)->>'orderId')::uuid id;
create temp table cree2 as select (create_order_with_items(p_tenant_id=>'a2000000-0000-4000-8000-000000000002', p_order_number=>'G-2', p_table_number=>null, p_customer_name=>null, p_customer_phone=>null, p_notes=>null, p_total=>3300,
  p_items=>'[{"menu_item_id":"a5000000-0000-4000-8000-000000000003","item_name":"Pizza","quantity":3,"price_at_order":950,"modifiers":[{"name":"Olives","price":0.75},{"name":"Thon","price":0.75}]}]'::jsonb,
  p_service_type=>'takeaway', p_subtotal=>3300, p_display_currency=>'EUR')->>'orderId')::uuid id;
select throws_ok($$select create_order_with_items(p_tenant_id=>'a2000000-0000-4000-8000-000000000001', p_order_number=>'G-9', p_table_number=>null, p_customer_name=>null, p_customer_phone=>null, p_notes=>null, p_total=>6000, p_items=>'[{"menu_item_id":"a5000000-0000-4000-8000-000000000001","item_name":"Burger","quantity":2,"price_at_order":3000,"modifiers":[{"name":"F","price":500}]}]'::jsonb, p_service_type=>'takeaway', p_subtotal=>6000)$$,'23514',null,'la base refuse un total qui oublie les options');
select is((select sum(private.montant_ligne(i.quantity,i.price_at_order,i.modifiers,'XOF'))::bigint from order_items i join cree on cree.id=i.order_id),(select subtotal::bigint from orders join cree using(id)),'XOF: lignes = sous-total (8000)');
select is((select sum(private.montant_ligne(i.quantity,i.price_at_order,i.modifiers,'EUR'))::bigint from order_items i join cree2 on cree2.id=i.order_id),3300::bigint,'EUR: 3 x (950 + 150) = 3300');
select is(private.montant_ligne(2,3000,'{"a":1}','XOF'),6000::bigint,'options non tableau');
select is(private.montant_ligne(2,3000,null,'XOF'),6000::bigint,'options nulles');
select is(private.montant_ligne(2,3000,'[{"name":"x"},{"price":"abc"},{"price":null},3,{"price":100}]','XOF'),6200::bigint,'prix illisible = 0');
select is(private.montant_ligne(1,950,'[{"price":1.5}]','USD'),1100::bigint,'USD: 950 + 150');
select is(private.montant_ligne(1,13,'[{"price":2}]',null),15::bigint,'ancienne commande sans devise: facteur 1');
select ok((select proparallel = 's' from pg_proc where oid = 'private.montant_ligne(integer,bigint,jsonb,text)'::regprocedure),'aide compatible avec le calcul en parallele');
reset role;
-- Paiement direct des notes, dates fixes. Note 1: 7000 + 500 de pourboire = 7500.
update orders set created_at='2026-01-14 11:00+00', tip_amount=500, paid_at='2026-01-14 11:30+00', status='served', server_id='a3000000-0000-4000-8000-000000000001', venue_id='a7000000-0000-4000-8000-000000000001' where id in (select id from cree);
insert into payments (tenant_id,order_id,amount,method,status,created_at) select 'a2000000-0000-4000-8000-000000000001',id,7500,'cash','completed','2026-01-14 11:30+00' from cree;
update orders set payment_status='paid' where id in (select id from cree);
insert into venues (id,tenant_id,name,slug,is_active) values ('a7000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','Salle','salle-ge',true);
update orders set created_at='2026-01-14 11:00+00', paid_at='2026-01-14 11:30+00', status='served', venue_id='a7000000-0000-4000-8000-000000000002' where id in (select id from cree2);
insert into payments (tenant_id,order_id,amount,method,status,created_at) select 'a2000000-0000-4000-8000-000000000002',id,3300,'cash','completed','2026-01-14 11:30+00' from cree2;
update orders set payment_status='paid' where id in (select id from cree2);
create temp table n(k text, tot int, pay int, remb int, st text, jremb timestamptz);
insert into n values ('entier',5000,5000,5000,'refunded','2026-01-14 12:30+00'),('acompte',4000,1500,0,'partial',null),('zero',0,0,0,'paid',null),('partiel',3000,3000,1000,'paid','2026-01-14 12:30+00');
insert into orders (id,tenant_id,order_number,subtotal,total,status,payment_status,paid_at,created_at,server_id,venue_id)
 select ('a8000000-0000-4000-8000-00000000000'||row_number() over(order by k))::uuid,'a2000000-0000-4000-8000-000000000001','N-'||k,tot,tot,'served',st,'2026-01-14 12:00+00','2026-01-14 12:00+00','a3000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000001' from n;
insert into payments (tenant_id,order_id,amount,method,status,created_at) select o.tenant_id,o.id,n.pay,'cash','completed','2026-01-14 12:00+00' from n join orders o on o.order_number='N-'||k;
insert into payments (tenant_id,order_id,amount,method,status,created_at) select o.tenant_id,o.id,n.remb,'cash','refunded',jremb from n join orders o on o.order_number='N-'||k where remb>0;
-- note payee la veille, remboursee en entier le 15
insert into orders (id,tenant_id,order_number,subtotal,total,status,payment_status,paid_at,created_at) values ('a8000000-0000-4000-8000-000000000009','a2000000-0000-4000-8000-000000000001','N-veille',2000,2000,'served','refunded','2026-01-10 12:00+00','2026-01-10 12:00+00');
insert into payments (tenant_id,order_id,amount,method,status,created_at) values ('a2000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000009',2000,'cash','completed','2026-01-10 12:00+00'),('a2000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000009',2000,'cash','refunded','2026-01-15 12:00+00');
set local role authenticated; set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';
\set T '''a2000000-0000-4000-8000-000000000001'''
\set J '''2026-01-14 00:00+00'',''2026-01-14 23:59:59+00'''
select is((select revenue from get_top_items(:T,:J) where item_name='Burger'),7000::numeric,'D9 plat: 2 x (3000+500)');
select is((select revenue from get_category_breakdown(:T,:J) where category='Plats'),7000::numeric,'D9 categorie');
select is((select revenue from get_venue_top_items(:T,:J) where item_name='Burger'),7000::bigint,'D9 espace');
select is((select revenue from get_dish_margins(:T,:J) where item_name='Burger'),6125::bigint,'D9 marge: 7000 - 875 de remise');
select is((select sum(revenue)::bigint from get_dish_margins(:T,:J)),7000::bigint,'marge: total net = 8000 - 1000');
select is((select revenue from get_top_items(:T,:J) where item_name='Jus'),1000::numeric,'temoin: plat sans option inchange');
select is((select total_revenue from get_order_summary(:T,:J)),11000::numeric,'CA inchange: 7500+0+1500+0+2000');
select is((select total_orders from get_order_summary(:T,:J)),3::bigint,'D10 notes: 3 (entier et zero exclues)');
select is((select avg_basket from get_order_summary(:T,:J)),3666.67::numeric,'D10 ticket moyen');
select is((select (revenue,order_count,avg_basket)::text from get_venue_report(:T,:J) where venue_name='Salle'),'(11000,3,3667)','D10 espace');
select is((select (orders,revenue)::text from get_server_performance(:T,:J)),'(3,11000)','D10 serveur');
select is((select (revenue,order_count)::text from get_daily_revenue(:T,:J,'UTC')),'(11000,3)','D10 jour');
select is((select (total_revenue,total_orders,avg_basket)::text from get_order_summary(:T,'2026-01-15 00:00+00','2026-01-15 23:59+00')),'(-2000,0,0)','remboursement seul: CA negatif, 0 note, moyenne 0');
select is((select (total_revenue,total_orders)::text from get_order_summary(:T,'2026-01-10 00:00+00','2026-01-10 23:59+00')),'(2000,1)','jour du paiement: la note reste comptee');
\set E '''a2000000-0000-4000-8000-000000000002'''
select is((select revenue from get_top_items(:E,:J)),3300::numeric,'EUR plat: 33,00 et pas 28,50 + 1,50');
select is((select revenue from get_category_breakdown(:E,:J)),3300::numeric,'EUR categorie');
select is((select revenue from get_venue_top_items(:E,:J)),3300::bigint,'EUR espace');
select is((select revenue from get_dish_margins(:E,:J)),3300::bigint,'EUR marge');
select throws_ok($$select private.montant_ligne(1,1,null,'XOF')$$,'42501',null,'aide interne fermee aux membres');
select * from finish();
rollback;

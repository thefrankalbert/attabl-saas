begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('c1000000-0000-4000-8000-00000000000'||n)::uuid, '00000000-0000-0000-0000-000000000000','authenticated','authenticated','suites'||n||'@test.local','x',now(),now() from generate_series(1,2) n;
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('c2000000-0000-4000-8000-00000000000a','suites-a','SUITES A',true,'pro','active','XOF');
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active) values
 ('c3000000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-00000000000a','c1000000-0000-4000-8000-000000000001','suites1@test.local',array['owner'],true),
 ('c3000000-0000-4000-8000-000000000002','c2000000-0000-4000-8000-00000000000a','c1000000-0000-4000-8000-000000000002','suites2@test.local',array['cashier'],true);
insert into public.table_sessions (id, tenant_id, table_number, status, closed_at) values
 ('c5000000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-00000000000a','T1','open',null),
 ('c5000000-0000-4000-8000-000000000002','c2000000-0000-4000-8000-00000000000a','T2','closed',now());
insert into public.coupons (id, tenant_id, code, discount_type, discount_value)
values ('c7000000-0000-4000-8000-000000000001','c2000000-0000-4000-8000-00000000000a','SUITES','fixed',20000);
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, tip_amount, session_id, discount_amount, coupon_id)
select ('c4000000-0000-4000-8000-0000000000'||lpad(g::text,2,'0'))::uuid,'c2000000-0000-4000-8000-00000000000a','SUI-'||g,
  9000, case when g in (10,11) then 0 else 9000 end, 'served','pending',0,
  case g when 1 then 'c5000000-0000-4000-8000-000000000001'::uuid when 8 then 'c5000000-0000-4000-8000-000000000002'::uuid end,
  case when g=10 then 9000 else 0 end, case when g=10 then 'c7000000-0000-4000-8000-000000000001'::uuid end
 from generate_series(1,12) g;
create temp table amorce();
create function pg_temp.o(n int) returns uuid language sql as $$ select ('c4000000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid $$;
create function pg_temp.t() returns uuid language sql as $$ select 'c2000000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.st(n int) returns text language sql as $$ select payment_status from public.orders where id = pg_temp.o(n) $$;
create function pg_temp.verse(n int, m bigint default null, k uuid default null, moyen text default 'cash') returns jsonb language sql as $$ select public.record_tender(pg_temp.o(n), pg_temp.t(), m, moyen, k) $$;
create function pg_temp.rend(n int, m numeric, k uuid default null, moyen text default 'cash') returns uuid language sql as $$ select public.record_refund(pg_temp.o(n), pg_temp.t(), m, moyen, null, k) $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- 1. acompte rendu en entier, table ouverte
select pg_temp.verse(1,1000); select pg_temp.rend(1,1000);
select is(pg_temp.st(1),'pending','acompte rendu en entier : note encore a encaisser');
select is(public.close_table_session_if_settled('c5000000-0000-4000-8000-000000000001', pg_temp.t()),'unsettled','sa table reste ouverte');
-- 2. rendu puis encaisse de nouveau
select is((public.encaisser_commande(pg_temp.o(1),pg_temp.t(),'cash')->>'paid')::boolean,true,'elle s encaisse depuis la caisse');
select is(pg_temp.st(1),'paid','puis elle est payee');
select is((select sum(case when status='refunded' then -amount else amount end) from payments where order_id=pg_temp.o(1))::bigint,9000::bigint,'registre : 9000 net');
-- 3. payee en entier puis rendue (temoin)
select pg_temp.verse(2); select pg_temp.rend(2,9000);
select is(pg_temp.st(2),'refunded','payee puis rendue en entier : remboursee');
-- 4. payee, rendue en deux fois
select pg_temp.verse(3); select pg_temp.rend(3,4000);
select is(pg_temp.st(3),'paid','payee, rendue en partie : reste payee');
select pg_temp.rend(3,5000); select is(pg_temp.st(3),'refunded','puis rendue en entier : remboursee');
-- 5. acompte rendu en partie
select pg_temp.verse(4,3000); select pg_temp.rend(4,1000); select is(pg_temp.st(4),'partial','acompte rendu en partie : partiel');
-- 6. annulee puis acompte rendu ; acompte rendu puis annulee
select pg_temp.verse(5,1000); reset role; update orders set status='cancelled' where id=pg_temp.o(5); set local role authenticated;
select pg_temp.rend(5,1000); select is(pg_temp.st(5),'refunded','annulee puis acompte rendu : remboursee');
select pg_temp.verse(6,1000); select pg_temp.rend(6,1000);
select lives_ok($$update public.orders set status='cancelled' where id=pg_temp.o(6)$$,'acompte rendu : la note peut etre annulee');
-- 7. acompte rendu puis offerte
select pg_temp.verse(7,1000); select pg_temp.rend(7,1000);
select is(public.offrir_commande(pg_temp.o(7),pg_temp.t(),'geste commercial',null),true,'acompte rendu : la note peut etre offerte');
select is(pg_temp.st(7),'comp','offerte'); 
-- 8. table deja fermee
select pg_temp.verse(8,1000); select pg_temp.rend(8,1000); select is(pg_temp.st(8),'pending','table fermee : la note reste a encaisser');
select is((select status from table_sessions where id='c5000000-0000-4000-8000-000000000002'),'closed','la table fermee n est pas rouverte');
-- 9. total monte apres paiement, puis rendu
select pg_temp.verse(9); reset role; update orders set total=10000, subtotal=10000 where id=pg_temp.o(9); set local role authenticated;
select pg_temp.rend(9,9000); select is(pg_temp.st(9),'refunded','total modifie apres paiement, rendue en entier : remboursee');
-- D6 / D7
select pg_temp.verse(12,2000,'c8000000-0000-4000-8000-000000000001');
select is((pg_temp.verse(12,2000,'c8000000-0000-4000-8000-000000000001')->>'inserted')::boolean,false,'meme geste rejoue : rien de plus');
select throws_ok($$select pg_temp.verse(12,5000,'c8000000-0000-4000-8000-000000000001')$$,'22023',null,'meme cle, autre montant : refus');
select throws_ok($$select pg_temp.verse(12,2000,'c8000000-0000-4000-8000-000000000001','card')$$,'22023',null,'meme cle, autre moyen : refus');
select is(pg_temp.rend(12,500,'c8000000-0000-4000-8000-000000000002'),pg_temp.rend(12,500,'c8000000-0000-4000-8000-000000000002'),'remboursement rejoue : meme ligne');
select throws_ok($$select pg_temp.rend(12,700,'c8000000-0000-4000-8000-000000000002')$$,'22023',null,'remboursement, autre montant : refus');
select is(pg_temp.rend(12,100.4,'c8000000-0000-4000-8000-000000000003'),pg_temp.rend(12,100.4,'c8000000-0000-4000-8000-000000000003'),'montant a decimales rejoue : meme ligne, pas un refus');
select is((select sum(case when status='refunded' then -amount else amount end) from payments where order_id=pg_temp.o(12))::bigint,1400::bigint,'registre : 1400 net');
-- Note a 0 : regle inchangee par cette migration
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select public.encaisser_commande(pg_temp.o(10),pg_temp.t(),'cash')$$,'42501',null,'caissiere : note a 0 par code promo, regle inchangee');
select throws_ok($$select public.encaisser_commande(pg_temp.o(11),pg_temp.t(),'cash')$$,'42501',null,'caissiere : note forcee a 0 sans code promo, refusee');
reset role;
select * from finish();
rollback;

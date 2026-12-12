-- Lot "commandes et argent" (audit 2026-12-03) : record_tender (3.2),
-- record_refund qui recalcule le statut, payments.currency et devise figee (D7).
-- Chaque regle a un temoin positif ET un temoin negatif.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(35);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('c1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'caissier-lc@test.local', 'x', now(), now()),
  ('c1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'chef-lc@test.local', 'x', now(), now()),
  ('c1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'proprio-lc@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('c2000000-0000-4000-8000-00000000000a', 'lc-a', 'LC A', true, 'pro', 'active', 'XOF'),
       ('c2000000-0000-4000-8000-00000000000b', 'lc-b', 'LC B', true, 'pro', 'active', 'XOF'),
       ('c2000000-0000-4000-8000-00000000000c', 'lc-c', 'LC C', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
        'c1000000-0000-4000-8000-000000000001', 'caissier-lc@test.local', array['cashier'], true),
       ('c3000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-00000000000a',
        'c1000000-0000-4000-8000-000000000002', 'chef-lc@test.local', array['chef'], true),
       ('c3000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-00000000000a',
        'c1000000-0000-4000-8000-000000000003', 'proprio-lc@test.local', array['owner'], true);

insert into public.table_sessions (id, tenant_id, table_number)
values ('c5000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a', 'T1');

insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, session_id, table_number)
values
  -- Paiement fractionne puis solde, table liberee.
  ('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
   'LC-1', 5000, 5000, 'served', 'pending', 0, 'c5000000-0000-4000-8000-000000000001', 'T1'),
  -- Panne du registre simulee.
  ('c4000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-00000000000a',
   'LC-2', 5000, 5000, 'served', 'pending', 0, null, null),
  ('c4000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-00000000000a',
   'LC-3', 5000, 5000, 'cancelled', 'pending', 0, null, null),
  ('c4000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-00000000000a',
   'LC-4', 5000, 5000, 'served', 'comp', 0, null, null),
  ('c4000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-00000000000b',
   'LC-5', 5000, 5000, 'served', 'pending', 0, null, null),
  -- Caisse: rejeu du meme encaissement (cle stable).
  ('c4000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-00000000000a',
   'LC-6', 5000, 5000, 'served', 'pending', 0, null, null),
  -- Caisse: deja payee en partie par un autre geste.
  ('c4000000-0000-4000-8000-000000000007', 'c2000000-0000-4000-8000-00000000000a',
   'LC-7', 5000, 5000, 'served', 'pending', 0, null, null);

create function public.test_lc_panne() returns trigger language plpgsql as $$
begin
  if new.order_id = 'c4000000-0000-4000-8000-000000000002' then
    raise exception 'registre indisponible' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger test_lc_panne before insert on public.payments
  for each row execute function public.test_lc_panne();

-- ---------------------------------------------------------------------------
-- record_tender : droits
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  '42501', null,
  'temoin negatif: un chef (sans orders.pay) ne peut pas encaisser');

set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-00000000000b', 1000, 'cash') $$,
  '42501', null,
  'tenant jamais cru: le caissier de A ne peut pas viser le restaurant B');

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'P0002', null,
  'une commande de B annoncee comme de A est introuvable');

-- ---------------------------------------------------------------------------
-- record_tender : versement partiel, rejeu, plafond, solde
-- ---------------------------------------------------------------------------
select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
     2000, 'cash', 'c6000000-0000-4000-8000-000000000001') ->> 'inserted'),
  'true', 'temoin positif: le caissier encaisse 2000 sur 5000');

reset role;
select is((select payment_status from public.orders where id = 'c4000000-0000-4000-8000-000000000001'),
  'partial', 'le statut est pose dans la meme transaction que le versement');
select is((select created_by from public.payments where order_id = 'c4000000-0000-4000-8000-000000000001'),
  'c3000000-0000-4000-8000-000000000001'::uuid, 'auteur derive de la session, jamais d un parametre');
select is((select currency from public.payments where order_id = 'c4000000-0000-4000-8000-000000000001'),
  'XOF', 'D7: la devise du versement est celle du restaurant');

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
     2000, 'cash', 'c6000000-0000-4000-8000-000000000001') ->> 'inserted'),
  'false', 'rejeu de la meme cle: aucun second mouvement');

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a', 4000, 'cash') $$,
  '22023', 'Montant superieur au solde du',
  'temoin negatif: 4000 sur un solde de 3000 est refuse');

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a', 1000, 'bitcoin') $$,
  '22023', 'Moyen de paiement inconnu',
  'moyen de paiement inconnu refuse (les gardes de table ne jouent pas en DEFINER)');

select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
     null, 'card', p_reference => 'TPE-C4-0001') ->> 'inserted'),
  'true', 'montant NULL = le solde restant');

reset role;
select is((select payment_status from public.orders where id = 'c4000000-0000-4000-8000-000000000001'),
  'paid', 'commande soldee par le versement du solde');
select is((select count(*)::int from public.payments where order_id = 'c4000000-0000-4000-8000-000000000001'),
  2, 'deux lignes au registre, une par versement');
select isnt((select paid_at from public.orders where id = 'c4000000-0000-4000-8000-000000000001'),
  null, 'paid_at pose au passage a paid');
select is((select payment_method::text from public.orders where id = 'c4000000-0000-4000-8000-000000000001'),
  'card', 'moyen dominant: carte 3000 contre especes 2000');
select is((select status from public.table_sessions where id = 'c5000000-0000-4000-8000-000000000001'),
  'closed', 'table liberee dans la meme transaction (payee et servie)');

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a',
     null, 'cash') ->> 'inserted'),
  'false', 'solder une commande deja soldee: rien a encaisser');

select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  '22023', null, 'commande annulee: refus');
select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  '22023', null, 'commande offerte: refus');

-- Atomicite: le registre echoue, la commande ne bouge pas.
select throws_ok(
  $$ select public.record_tender('c4000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-00000000000a', null, 'cash') $$,
  'P0001', null, 'panne du registre: l appel echoue');

reset role;
select is((select payment_status from public.orders where id = 'c4000000-0000-4000-8000-000000000002'),
  'pending', 'atomicite: commande toujours a encaisser apres la panne');
select is((select count(*)::int from public.payments where order_id = 'c4000000-0000-4000-8000-000000000002'),
  0, 'atomicite: aucune ligne au registre');

-- Caisse (service_role) : rejeu avec la cle stable de la vente = UN versement.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-00000000000a',
     null, 'cash', 'c6000000-0000-4000-8000-000000000006', 'c3000000-0000-4000-8000-000000000001', true) ->> 'inserted'),
  'true', 'caisse: premier envoi, le solde est encaisse');
select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-00000000000a',
     null, 'cash', 'c6000000-0000-4000-8000-000000000006', 'c3000000-0000-4000-8000-000000000001', true) ->> 'inserted'),
  'false', 'caisse: rejeu de la meme cle, aucun second versement');
reset role;
select is((select count(*)::int from public.payments where order_id = 'c4000000-0000-4000-8000-000000000006'),
  1, 'rejeu: une seule ligne au registre');

-- p_require_pending: une commande deja payee en partie n'est pas soldee par la caisse.
insert into public.payments (tenant_id, order_id, amount, method, status)
values ('c2000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000007', 1000, 'cash', 'completed');
update public.orders set payment_status = 'partial' where id = 'c4000000-0000-4000-8000-000000000007';
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000007', 'c2000000-0000-4000-8000-00000000000a',
     null, 'cash', 'c6000000-0000-4000-8000-000000000007', 'c3000000-0000-4000-8000-000000000001', true) ->> 'inserted'),
  'false', 'temoin negatif: deja payee en partie, la caisse n encaisse pas le reste');
select is(
  (public.record_tender('c4000000-0000-4000-8000-000000000007', 'c2000000-0000-4000-8000-00000000000a',
     null, 'cash', 'c6000000-0000-4000-8000-000000000008', 'c3000000-0000-4000-8000-000000000001', false) ->> 'payment_status'),
  'paid', 'temoin positif: sans p_require_pending (fiche commande), le solde est encaisse');
reset role;

-- Droits de la fonction.
select ok(not has_function_privilege('anon', 'public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text,bigint)', 'EXECUTE'),
  'anon ne peut pas appeler record_tender');
select ok(has_function_privilege('authenticated', 'public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text,bigint)', 'EXECUTE'),
  'temoin: authenticated peut appeler record_tender');

-- ---------------------------------------------------------------------------
-- record_refund : statut recalcule dans la transaction
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000003","role":"authenticated"}';
select lives_ok(
  $$ select public.record_refund('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'le proprietaire rembourse 1000');
reset role;
select is((select payment_status from public.orders where id = 'c4000000-0000-4000-8000-000000000001'),
  'paid', 'remboursement: statut recalcule sans appel applicatif (note soldee, remboursement partiel: reste paid, migration 20261213090000)');

-- ---------------------------------------------------------------------------
-- D7 : devise
-- ---------------------------------------------------------------------------
insert into public.payments (tenant_id, order_id, amount, method, status, currency)
values ('c2000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000001', 1, 'cash', 'completed', 'EUR');
select is((select currency from public.payments where amount = 1 and order_id = 'c4000000-0000-4000-8000-000000000001'),
  'XOF', 'la devise du versement est imposee, jamais celle de l appelant');

select throws_ok(
  $$ update public.tenants set currency = 'EUR' where id = 'c2000000-0000-4000-8000-00000000000a' $$,
  '23514', null, 'temoin negatif: devise figee des qu une commande existe');
select lives_ok(
  $$ update public.tenants set currency = 'XOF', name = 'LC A bis' where id = 'c2000000-0000-4000-8000-00000000000a' $$,
  'la meme devise renvoyee par le formulaire passe');
select lives_ok(
  $$ update public.tenants set currency = 'EUR' where id = 'c2000000-0000-4000-8000-00000000000c' $$,
  'temoin positif: un restaurant sans commande change de devise');

select * from finish();
rollback;

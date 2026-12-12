-- Migration 20261213140000_monnaie_rendue_et_remboursement.sql.
--
-- A. Monnaie rendue (decision du proprietaire du 2026-12-12, standard des
--    caisses eprouvees Square / Odoo / Loyverse) : la caisse transmet la somme
--    remise par le client pour un versement en especes, le registre la garde
--    dans `payments.cash_tendered`, le recu affiche "Remis" et "Rendu" (rendu
--    calcule, jamais stocke). Une somme incoherente est IGNOREE (NULL) et ne
--    bloque JAMAIS l'encaissement.
-- B. Constat M5 : un remboursement ne rouvre jamais une note soldee. Une
--    note soldee puis remboursee en partie reste `paid` (plus de reste) ;
--    remboursee en totalite elle passe `refunded` et peut etre encaissee a
--    nouveau (correction). Une note payee en partie ne change pas.
--
-- Chaque regle a un temoin positif ET un temoin negatif.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(66);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'proprio-monnaie@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('a2000000-0000-4000-8000-00000000000a', 'monnaie-a', 'MONNAIE A', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('a3000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-00000000000a',
        'a1000000-0000-4000-8000-000000000001', 'proprio-monnaie@test.local', array['owner'], true);

insert into public.house_accounts (id, tenant_id, name)
values ('a6000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-00000000000a', 'Ardoise M');

-- Commandes 01 a 16 : 5 000 (monnaie rendue). 20 a 24 : 8 500 (M5).
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, house_account_id)
select ('a4000000-0000-4000-8000-0000000000' || lpad(g::text, 2, '0'))::uuid,
       'a2000000-0000-4000-8000-00000000000a', 'MON-' || g,
       case when g >= 20 then 8500 else 5000 end, case when g >= 20 then 8500 else 5000 end,
       'served', 'pending', 0,
       case when g = 23 then 'a6000000-0000-4000-8000-000000000001'::uuid end
  from generate_series(1, 24) g
 where g <= 16 or g >= 20;

-- ---------------------------------------------------------------------------
-- A. Schema et droits
-- ---------------------------------------------------------------------------
select has_column('public', 'payments', 'cash_tendered', 'payments.cash_tendered existe');
select col_type_is('public', 'payments', 'cash_tendered', 'bigint', 'cash_tendered est un bigint (unites mineures)');
select col_is_null('public', 'payments', 'cash_tendered', 'cash_tendered est nullable (historique intact)');
select ok(to_regprocedure('public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text)') is null,
  'l ancienne signature a 9 arguments de record_tender n existe plus (pas de PGRST203)');
select ok(to_regprocedure('public.encaisser_commande(uuid,uuid,text,bigint,uuid,uuid,text)') is null,
  'l ancienne signature a 7 arguments de encaisser_commande n existe plus (pas de PGRST203)');
select ok(not has_function_privilege('anon', 'public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text,bigint)', 'EXECUTE'),
  'anon ne peut pas appeler record_tender');
select ok(has_function_privilege('authenticated', 'public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text,bigint)', 'EXECUTE'),
  'authenticated peut appeler record_tender');
select ok(not has_function_privilege('anon', 'public.encaisser_commande(uuid,uuid,text,bigint,uuid,uuid,text,bigint)', 'EXECUTE'),
  'anon ne peut pas appeler encaisser_commande');
select ok(has_function_privilege('authenticated', 'public.encaisser_commande(uuid,uuid,text,bigint,uuid,uuid,text,bigint)', 'EXECUTE'),
  'authenticated peut appeler encaisser_commande');

-- ---------------------------------------------------------------------------
-- A. Somme remise via record_tender (membre connecte)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_cash_tendered => 10000) $$,
  'especes : 10 000 remis pour 5 000');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_cash_tendered => 5000) $$,
  'especes : appoint exact');
select is(
  (public.record_tender('a4000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-00000000000a',
     p_method => 'cash', p_cash_tendered => 4999) ->> 'inserted')::boolean,
  true, 'especes : 4 999 remis pour 5 000, l encaissement passe quand meme');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_cash_tendered => 0) $$,
  'especes : remis 0, l encaissement passe');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_cash_tendered => -1) $$,
  'especes : remis negatif, l encaissement passe');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000006', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash') $$,
  'especes : ancien appel sans somme remise');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000007', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'card', p_cash_tendered => 10000) $$,
  'carte avec une somme remise : l encaissement passe');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000008', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'wave', p_reference => 'WAVE-MONNAIE-1', p_cash_tendered => 10000) $$,
  'Wave avec reference et somme remise : l encaissement passe');
-- Deux parts en especes, chacune sa somme remise.
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000009', 'a2000000-0000-4000-8000-00000000000a',
       3000, 'cash', p_cash_tendered => 5000) $$,
  'premiere part : 3 000 en especes, 5 000 remis');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000009', 'a2000000-0000-4000-8000-00000000000a',
       2000, 'cash', p_cash_tendered => 2000) $$,
  'deuxieme part : 2 000 en especes, appoint');
-- Rejeu : la ligne d'origine garde sa somme remise.
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000010', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash', p_client_request_id => 'a7000000-0000-4000-8000-000000000001',
       p_cash_tendered => 10000) $$,
  'encaissement avec cle de rejeu');
select is(
  (public.record_tender('a4000000-0000-4000-8000-000000000010', 'a2000000-0000-4000-8000-00000000000a',
     p_method => 'cash', p_client_request_id => 'a7000000-0000-4000-8000-000000000001',
     p_cash_tendered => 20000) ->> 'inserted')::boolean,
  false, 'rejeu avec une autre somme remise : rien n est insere');
-- Bouton "Payer" de la caisse, pourboire ajoute : remis compare au total pourboire compris.
select is(
  (public.encaisser_commande('a4000000-0000-4000-8000-000000000011', 'a2000000-0000-4000-8000-00000000000a',
     'cash', 500, p_cash_tendered => 10000) ->> 'paid')::boolean,
  true, 'encaisser_commande : especes, pourboire 500, 10 000 remis');
reset role;

select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000001'),
  10000::bigint, 'positif : 10 000 remis est garde');
select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000002'),
  5000::bigint, 'positif de la borne : appoint exact garde (rendu 0)');
select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000003'),
  null::bigint, 'negatif : remis inferieur au montant ignore (NULL), jamais une valeur fausse');
select is((select count(*)::int from public.payments
            where order_id in ('a4000000-0000-4000-8000-000000000004', 'a4000000-0000-4000-8000-000000000005',
                               'a4000000-0000-4000-8000-000000000006')
              and cash_tendered is null and amount = 5000),
  3, 'negatif : remis 0, negatif ou absent ecrit NULL, montant encaisse intact');
select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000007'),
  null::bigint, 'negatif : carte, aucune somme remise gardee');
select results_eq(
  $$ select cash_tendered, reference from public.payments where order_id = 'a4000000-0000-4000-8000-000000000008' $$,
  $$ values (null::bigint, 'WAVE-MONNAIE-1'::text) $$,
  'negatif : Wave, aucune somme remise, reference ecrite');
select results_eq(
  $$ select amount, cash_tendered from public.payments
      where order_id = 'a4000000-0000-4000-8000-000000000009' order by amount desc $$,
  $$ values (3000::bigint, 5000::bigint), (2000::bigint, 2000::bigint) $$,
  'deux parts : chaque ligne garde sa somme remise');
select results_eq(
  $$ select count(*)::int, max(cash_tendered) from public.payments
      where order_id = 'a4000000-0000-4000-8000-000000000010' $$,
  $$ values (1, 10000::bigint) $$,
  'rejeu : une seule ligne, somme remise d origine');
select results_eq(
  $$ select amount, cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000011' $$,
  $$ values (5500::bigint, 10000::bigint) $$,
  'encaisser_commande : ligne de 5 500 pourboire compris, 10 000 remis');

-- Route de caisse (cle de service), auteur nomme.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  (public.encaisser_commande('a4000000-0000-4000-8000-000000000012', 'a2000000-0000-4000-8000-00000000000a',
     'cash', 0, null, 'a3000000-0000-4000-8000-000000000001', null, 6000) ->> 'paid')::boolean,
  true, 'vente POS (cle de service) : especes, 6 000 remis');
reset role;
select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000012'),
  6000::bigint, 'vente POS : somme remise gardee');
-- Le controle differe "paid exige le registre" lit l'etat COURANT. En
-- production chaque appel est sa propre transaction ; ici tout tient dans une
-- seule, on vide donc la file en postgres (controle saute) avant la suite.
reset role;
set constraints all immediate;
set constraints all deferred;

-- ---------------------------------------------------------------------------
-- A. Contrainte de table : tient aussi pour une insertion directe
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000013', 1000, 'card', 'completed', 1000) $$,
  '23514', null, 'insertion directe : carte avec somme remise refusee');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000013', 5000, 'cash', 'completed', 4000) $$,
  '23514', null, 'insertion directe : remis inferieur au montant refuse');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000013', 1000, 'cash', 'completed', 6000) $$,
  'insertion directe : especes, remis superieur, acceptee');
select lives_ok(
  $$ select public.record_refund('a4000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'remboursement d une ligne especes');
reset role;
select is((select cash_tendered from public.payments
            where order_id = 'a4000000-0000-4000-8000-000000000001' and status = 'refunded'),
  null::bigint, 'le remboursement ne porte jamais de somme remise');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000014', 100, 'cash', 'refunded', 100) $$,
  '23514', null, 'contrainte : une ligne refunded avec somme remise est refusee');

-- ---------------------------------------------------------------------------
-- B. M5 : un remboursement ne rouvre jamais une note soldee
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- 20 : soldee 8 500, puis 1 000 rendus.
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000020', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash') $$,
  'note soldee 8 500');
select lives_ok(
  $$ select public.record_refund('a4000000-0000-4000-8000-000000000020', 'a2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'puis 1 000 rembourses');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000020'),
  'paid', 'M5 : apres un remboursement partiel la note soldee reste payee');
select is(
  (public.record_tender('a4000000-0000-4000-8000-000000000020', 'a2000000-0000-4000-8000-00000000000a',
     p_method => 'cash') ->> 'inserted')::boolean,
  false, 'M5 : "encaisser le solde" n encaisse rien (aucun reste)');
select throws_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000020', 'a2000000-0000-4000-8000-00000000000a',
       1000, 'cash') $$,
  '22023', 'Montant superieur au solde du', 'M5 : reencaisser l argent rendu est refuse');
select lives_ok(
  $$ select public.record_refund('a4000000-0000-4000-8000-000000000020', 'a2000000-0000-4000-8000-00000000000a', 7500, 'cash') $$,
  'remboursement du reste (7 500)');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000020'),
  'refunded', 'remboursement total : la note passe remboursee');

-- 21 : payee en partie SANS remboursement (comportement inchange).
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000021', 'a2000000-0000-4000-8000-00000000000a', 5000, 'cash') $$,
  'acompte de 5 000 sur 8 500');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000021'),
  'partial', 'temoin : une note payee en partie sans remboursement reste partial');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000021', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash') $$,
  'encaisser le solde');
select results_eq(
  $$ select amount from public.payments where order_id = 'a4000000-0000-4000-8000-000000000021'
      and status = 'completed' order by amount desc $$,
  $$ values (5000::bigint), (3500::bigint) $$,
  'temoin : le solde encaisse vaut 3 500');

-- 22 : payee en partie, AVEC remboursement : comportement inchange (le reste
-- reste du - net ; la caisse ne la propose pas, decision humaine sur la fiche).
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000022', 'a2000000-0000-4000-8000-00000000000a', 5500, 'cash');
     select public.record_refund('a4000000-0000-4000-8000-000000000022', 'a2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'acompte de 5 500 sur 8 500 puis 1 000 rembourses');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000022'),
  'partial', 'la note reste partial (3 000 jamais payes)');
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000022', 'a2000000-0000-4000-8000-00000000000a',
       p_method => 'cash') $$,
  'encaisser le solde apres remboursement');
select results_eq(
  $$ select amount from public.payments where order_id = 'a4000000-0000-4000-8000-000000000022'
      and status = 'completed' order by amount desc $$,
  $$ values (5500::bigint), (4000::bigint) $$,
  'temoin : note partielle remboursee, le solde reste du - net (4 000), inchange');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000022'),
  'paid', 'la note est soldee');
select lives_ok($$ set constraints all immediate $$,
  'controle differe : la note soldee au registre est acceptee');
set constraints all deferred;

-- 23 : ardoise, note soldee puis remboursee en partie : elle reste payee et
-- ne compte plus dans l'encours (avant : repassee partial, 1 000 "dus").
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000023', 'a2000000-0000-4000-8000-00000000000a', p_method => 'cash');
     select public.record_refund('a4000000-0000-4000-8000-000000000023', 'a2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
  'ardoise : 8 500 encaisses puis 1 000 rembourses');
select results_eq(
  $$ select open_orders, outstanding from public.get_house_account_balances('a2000000-0000-4000-8000-00000000000a')
      where account_id = 'a6000000-0000-4000-8000-000000000001' $$,
  $$ values (0::bigint, 0::bigint) $$,
  'M5 : l ardoise ne reclame pas l argent rendu (aucune commande ouverte, encours 0)');

-- 24 : remboursee en totalite puis encaissee a nouveau (correction d'un
-- encaissement saisi sur la mauvaise commande) : toujours possible.
select lives_ok(
  $$ select public.record_tender('a4000000-0000-4000-8000-000000000024', 'a2000000-0000-4000-8000-00000000000a', p_method => 'cash');
     select public.record_refund('a4000000-0000-4000-8000-000000000024', 'a2000000-0000-4000-8000-00000000000a', 8500, 'cash') $$,
  'note soldee puis remboursee en totalite');
select is(
  (public.record_tender('a4000000-0000-4000-8000-000000000024', 'a2000000-0000-4000-8000-00000000000a',
     p_method => 'card') ->> 'inserted')::boolean,
  true, 'temoin : une note remboursee en totalite peut etre encaissee a nouveau');
select is((select payment_status from public.orders where id = 'a4000000-0000-4000-8000-000000000024'),
  'paid', 'temoin : apres le nouvel encaissement la note est payee');

-- Le controle differe "paid exige le registre" lit l'etat COURANT. En
-- production chaque appel est sa propre transaction ; ici tout tient dans une
-- seule, on vide donc la file en postgres (controle saute) avant la suite.
reset role;
set constraints all immediate;
set constraints all deferred;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';
-- Temoin negatif du controle differe : une note entierement remboursee ne
-- repasse pas payee par une ecriture directe.
select throws_ok(
  $$ update public.orders set payment_status = 'paid' where id = 'a4000000-0000-4000-8000-000000000020';
     set constraints all immediate $$,
  '42501', 'Une commande ne passe payee que si le registre des paiements couvre son du',
  'temoin negatif : une note remboursee en totalite ne repasse pas payee');
reset role;

-- ---------------------------------------------------------------------------
-- A. Plafond en base de la somme remise : 1 000 000 000 unites mineures, la
--    meme borne que la validation zod (CASH_TENDERED_MAX_MINOR).
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.record_tender('a4000000-0000-4000-8000-000000000015', 'a2000000-0000-4000-8000-00000000000a',
  p_method => 'cash', p_cash_tendered => 1000000001);
select public.record_tender('a4000000-0000-4000-8000-000000000016', 'a2000000-0000-4000-8000-00000000000a',
  p_method => 'cash', p_cash_tendered => 1000000000);
reset role;
select results_eq(
  $$ select amount, cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000015' $$,
  $$ values (5000::bigint, null::bigint) $$,
  'negatif : au-dessus du plafond, la somme remise est ignoree et l encaissement passe');
select is((select cash_tendered from public.payments where order_id = 'a4000000-0000-4000-8000-000000000016'),
  1000000000::bigint, 'positif de la borne : le plafond exact est garde');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, currency, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000013', 1000, 'cash',
             'completed', 'XOF', 1000000001) $$,
  '23514', null, 'negatif : une ecriture directe au-dessus du plafond est refusee par la contrainte');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, currency, cash_tendered)
     values ('a2000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-000000000013', 1000, 'cash',
             'completed', 'XOF', 1000000000) $$,
  'positif : une ecriture directe au plafond exact passe');

select * from finish();
rollback;

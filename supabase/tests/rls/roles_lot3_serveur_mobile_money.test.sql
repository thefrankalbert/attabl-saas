-- Lot 3 des roles : le serveur (`orders.pay` borne) encaisse les moyens mobile
-- money DECLARES seulement (F.4). record_tender, l'unique chemin, porte la
-- regle. conception-lot3 E.1 (lot3_serveur_qr_marchand). Temoins positifs et
-- negatifs.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(20);

\ir ../lot2_jeu_commun.sql

-- Commandes de S1 (11), du jour, 1 000 : 20 a 27. 27 est sur la table T1,
-- servie, dans une session ouverte.
insert into public.table_sessions (id, tenant_id, table_number)
values ('c2000000-0000-4000-8000-000000000701', 'c2000000-0000-4000-8000-00000000000a', 'T9');
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, server_id,
                           session_id, table_number)
select ('c2000000-0000-4000-8000-0000000003' || g)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L3S-' || g, 1000, 1000, case when g = 27 then 'delivered' else 'pending' end, 'pending',
       'c2000000-0000-4000-8000-000000000211',
       case when g = 27 then 'c2000000-0000-4000-8000-000000000701'::uuid end,
       case when g = 27 then 'T9' end
  from generate_series(20, 27) g;

select is(private.moyens_compte_marchand(), array['wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money'],
          'liste du compte marchand (miroir de MERCHANT_METHOD_IDS)');

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select is((public.record_tender('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a',
             1000, 'orange_money', p_reference => 'OM-C2-0320') ->> 'inserted')::boolean, true,
          'serveur borne : Orange Money accepte');
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000321', 'c2000000-0000-4000-8000-00000000000a', 1000, 'cash') $$,
                 '42501', null, 'serveur borne : especes refusees par la base');
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000321', 'c2000000-0000-4000-8000-00000000000a', 1000, 'card') $$,
                 '42501', null, 'serveur borne : carte refusee par la base');
select is((public.encaisser_commande('c2000000-0000-4000-8000-000000000322', 'c2000000-0000-4000-8000-00000000000a',
             'wave', p_reference => 'WAVE-C2-0322') ->> 'paid')::boolean, true,
          'serveur borne : encaisser_commande en Wave accepte');
select throws_ok($$ select public.encaisser_commande('c2000000-0000-4000-8000-000000000323', 'c2000000-0000-4000-8000-00000000000a', 'cash') $$,
                 '42501', null, 'serveur borne : encaisser_commande en especes refuse');
select throws_ok($$ insert into public.payments (tenant_id, order_id, amount, method, status)
                    values ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000323', 1000, 'orange_money', 'completed') $$,
                 '42501', null, 'serveur : insertion directe au registre refusee (record_tender seul chemin)');
select throws_ok($$ update public.orders set notes = 'x' where id = 'c2000000-0000-4000-8000-000000000323' $$,
                 '42501', null, 'serveur : changer la note refuse');
select throws_ok($$ update public.orders set payment_status = 'paid' where id = 'c2000000-0000-4000-8000-000000000323' $$,
                 '42501', null, 'serveur : basculer payee sans registre refuse');
select throws_ok($$ update public.orders set house_account_id = 'c2000000-0000-4000-8000-000000000631'
                    where id = 'c2000000-0000-4000-8000-000000000323' $$,
                 '42501', null, 'serveur : mettre sur une ardoise refuse');
-- Table liberee apres un encaissement mobile money (fermeture ouverte au niveau borne).
select is((public.record_tender('c2000000-0000-4000-8000-000000000327', 'c2000000-0000-4000-8000-00000000000a',
             null, 'mtn_momo', p_reference => 'MTN-C2-0327') ->> 'inserted')::boolean, true, 'serveur : solde de la table en MTN');
reset role;
select is((select status from public.table_sessions where id = 'c2000000-0000-4000-8000-000000000701'), 'closed',
          'la table est liberee dans la meme transaction');
select is((select payment_status from public.orders where id = 'c2000000-0000-4000-8000-000000000320'), 'paid',
          'statut recalcule a payee');

-- Caissier (entier) : especes acceptees.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is((public.record_tender('c2000000-0000-4000-8000-000000000324', 'c2000000-0000-4000-8000-00000000000a',
             1000, 'cash') ->> 'inserted')::boolean, true, 'temoin : caissier, especes acceptees');

-- Serveur dont le proprietaire a retire "Encaisser" : plus rien.
reset role;
update public.admin_users set permission_overrides = '{"orders.pay": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000211';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}';
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000325', 'c2000000-0000-4000-8000-00000000000a', 1000, 'wave') $$,
                 '42501', null, 'serveur sans Encaisser : mobile money refuse aussi');
reset role;
update public.admin_users set permission_overrides = '{}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000211';

-- Role service (route caisse) : l'auteur nomme borne ne passe pas les especes.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000325', 'c2000000-0000-4000-8000-00000000000a',
                    1000, 'cash', null, 'c2000000-0000-4000-8000-000000000211') $$,
                 '42501', null, 'role service + auteur serveur : especes refusees');
select is((public.record_tender('c2000000-0000-4000-8000-000000000325', 'c2000000-0000-4000-8000-00000000000a',
             1000, 'free_money', null, 'c2000000-0000-4000-8000-000000000211',
             p_reference => 'FREE-C2-0325') ->> 'inserted')::boolean, true,
          'role service + auteur serveur : Free Money accepte');
select is((public.record_tender('c2000000-0000-4000-8000-000000000326', 'c2000000-0000-4000-8000-00000000000a',
             1000, 'cash', null, 'c2000000-0000-4000-8000-000000000206') ->> 'inserted')::boolean, true,
          'temoin : role service + auteur caissier : especes acceptees');
reset role;

-- private.peut_encaisser : temoin direct des trois niveaux.
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-000000000111","role":"authenticated"}', true);
select ok(private.peut_encaisser('c2000000-0000-4000-8000-00000000000a', 'wave')
          and not private.peut_encaisser('c2000000-0000-4000-8000-00000000000a', 'cash'),
          'peut_encaisser : borne = compte marchand seulement');
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-000000000104","role":"authenticated"}', true);
select ok(not private.peut_encaisser('c2000000-0000-4000-8000-00000000000a', 'wave'),
          'peut_encaisser : cuisinier (aucun droit) = rien');

select * from finish();
rollback;

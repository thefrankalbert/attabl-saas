-- Lot 3 des roles : corrections apres les audits de la PR #540 (securite,
-- regressions, conformite). Chaque regle a un temoin positif ET un temoin
-- negatif.
--   A. Journal : les actions du lot 3 ne s'ecrivent que par la base.
--   B. Caisse a l'aveugle : limite connue, le caissier lit les paiements.
--   C. Alerte F.2 : code bloque = notification au proprietaire et aux gerants.
--   D. Remboursement : l'idempotence passe avant la consommation du code.
--   E. Encaissement par la cle de service : auteur obligatoire et autorise.
--   F. search_path vide des fonctions recreees.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

\ir ../lot2_jeu_commun.sql

-- Membres de A : 01 owner, 02 manager, 04 cook, 06 cashier, 11 waiter S1.
insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000202', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('482913', extensions.gen_salt('bf', 4)));

-- Commandes du test (A, 1 000, du jour) : 20 payee en especes, 21 et 22 dues.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, server_id)
select ('c2000000-0000-4000-8000-0000000003' || g)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L3C-' || g, 1000, 1000, 'pending', 'pending', 'c2000000-0000-4000-8000-000000000211'
  from generate_series(20, 22) g;
insert into public.payments (tenant_id, order_id, amount, method, status, created_by) values
  ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000320', 1000, 'cash', 'completed',
   'c2000000-0000-4000-8000-000000000206');
update public.orders set payment_status = 'paid', paid_at = now()
 where id = 'c2000000-0000-4000-8000-000000000320';

create temp table t_res (nom text primary key, id uuid) on commit drop;
grant all on t_res to authenticated, service_role;

-- ------------------------------------------------------------------ A. Journal
-- La garde ne doit pas dependre de la politique d'insertion directe (la PR
-- #538 la retire) : pour juger la GARDE seule, ce test ouvre l'insertion
-- directe dans sa propre transaction (annulee a la fin).
grant insert on public.audit_log to authenticated;
create policy t_insertion_ouverte on public.audit_log for insert to authenticated with check (true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ insert into public.audit_log (tenant_id, action, entity_type, metadata)
                    values ('c2000000-0000-4000-8000-00000000000a', 'manager_override_used', 'order',
                            '{"approbateur_nom": "Le gerant"}'::jsonb) $$,
                 '42501', 'Cette ligne du journal ne s''ecrit que par la base',
                 'un membre ne fabrique pas une ligne "Valide par"');
select throws_ok($$ insert into public.audit_log (tenant_id, action, entity_type)
                    values ('c2000000-0000-4000-8000-00000000000a', 'cash_session_closed', 'cash_session') $$,
                 '42501', 'Cette ligne du journal ne s''ecrit que par la base',
                 'un membre ne fabrique pas une cloture de caisse');
select lives_ok($$ insert into public.audit_log (tenant_id, action, entity_type)
                   values ('c2000000-0000-4000-8000-00000000000a', 'update', 'order') $$,
                'temoin : une autre action passe la garde (le refus vient bien de l action)');
select throws_ok($$ insert into public.audit_log (tenant_id, action, entity_type, metadata)
                    values ('c2000000-0000-4000-8000-00000000000a', 'update', 'order',
                            '{"approbateur_nom": "Le gerant"}'::jsonb) $$,
                 '42501', 'Cette ligne du journal ne s''ecrit que par la base',
                 'une action NON reservee portant approbateur_nom est refusee');
select throws_ok($$ insert into public.audit_log (tenant_id, action, entity_type, metadata)
                    values ('c2000000-0000-4000-8000-00000000000a', 'order_cancelled', 'order',
                            '{"approbateur_id": "c2000000-0000-4000-8000-000000000202"}'::jsonb) $$,
                 '42501', 'Cette ligne du journal ne s''ecrit que par la base',
                 'une action NON reservee portant approbateur_id est refusee');
select lives_ok($$ insert into public.audit_log (tenant_id, action, entity_type, metadata)
                   values ('c2000000-0000-4000-8000-00000000000a', 'update', 'order',
                           '{"motif": "correction"}'::jsonb) $$,
                'temoin : update avec d autres metadonnees passe');
-- Positif : une fonction DEFINER du lot 3 ecrit sa ligne sous la session du membre.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101","role":"authenticated"}';
select lives_ok($$ select public.definir_mon_code('c2000000-0000-4000-8000-00000000000a', '731946') $$,
                'le proprietaire definit son code (fonction DEFINER)');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'manager_code_set'
                    and entity_id = 'c2000000-0000-4000-8000-000000000201'),
          'la fonction DEFINER ecrit manager_code_set malgre la garde');
set local role service_role;
select lives_ok($$ insert into public.audit_log (tenant_id, action, entity_type)
                   values ('c2000000-0000-4000-8000-00000000000a', 'cash_counted', 'cash_session') $$,
                'temoin : le serveur applicatif (service_role) n est pas vise');
reset role;
drop policy t_insertion_ouverte on public.audit_log;
revoke insert on public.audit_log from authenticated;

-- ------------------------------------------- B. Caisse a l'aveugle : limite connue
-- Decision par defaut (recommandation adoptee) : le caissier (`orders.pay`
-- entier) voit chaque paiement pour rendre la monnaie, il peut donc additionner
-- les especes. Il ne lit jamais l'attendu ni l'ecart calcules par la base.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is((select count(*)::int from public.payments
            where order_id = 'c2000000-0000-4000-8000-000000000320'),
          1, 'limite connue : le caissier lit les paiements de la journee');
select is((select count(*)::int from public.cash_sessions), 0,
          'temoin : il ne lit toujours pas les sessions (attendu, ecart)');

-- ------------------------------------------------------- C. Alerte F.2
reset role;
update private.codes_responsables set echecs = 8
 where admin_user_id = 'c2000000-0000-4000-8000-000000000202';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
         'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000321');
reset role;
select is((select count(*)::int from public.notifications where title = 'Code de validation bloque'),
          0, 'temoin : 9 erreurs, pas encore d alerte');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select is(public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
            'c2000000-0000-4000-8000-000000000202', '111112', 'c2000000-0000-4000-8000-000000000321') ->> 'raison',
          'code_faux', '10e erreur : code bloque');
reset role;
select results_eq($$ select user_id from public.notifications
                      where title = 'Code de validation bloque' and type = 'warning'
                        and tenant_id = 'c2000000-0000-4000-8000-00000000000a'
                      order by user_id $$,
                  $$ values ('c2000000-0000-4000-8000-000000000101'::uuid),
                            ('c2000000-0000-4000-8000-000000000102'::uuid) $$,
                  'alerte personnelle au proprietaire et au gerant, a eux seuls');
select ok((select bool_and(body like '%Derniere tentative%') from public.notifications
            where title = 'Code de validation bloque'),
          'l alerte dit qui a tente');
update private.codes_responsables set echecs = 0, bloque_jusqu = null
 where admin_user_id = 'c2000000-0000-4000-8000-000000000202';
delete from private.essais_code_employes;

-- ------------------------------------------- D. Remboursement rejoue
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
insert into t_res
select 'aut', (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'refund',
                 'c2000000-0000-4000-8000-000000000202', '482913',
                 'c2000000-0000-4000-8000-000000000320', null, 300) ->> 'autorisation_id')::uuid;
insert into t_res
select 'r1', public.record_refund('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a',
                                  300, 'cash', null, 'c2000000-0000-4000-8000-0000000009a1',
                                  (select id from t_res where nom = 'aut'));
select is(public.record_refund('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a',
                               300, 'cash', null, 'c2000000-0000-4000-8000-0000000009a1',
                               (select id from t_res where nom = 'aut')),
          (select id from t_res where nom = 'r1'),
          'rejeu reseau du meme remboursement : meme paiement, pas de 42501');
select throws_ok($$ select public.record_refund('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a',
                                               300, 'cash', null, 'c2000000-0000-4000-8000-0000000009a2',
                                               (select id from t_res where nom = 'aut')) $$,
                 '42501', null, 'temoin : un NOUVEAU remboursement avec la meme autorisation est refuse');
reset role;
select is((select count(*)::int from public.payments
            where order_id = 'c2000000-0000-4000-8000-000000000320' and status = 'refunded'),
          1, 'un seul remboursement au registre');

-- ------------------------------------------- E. Encaissement par la cle de service
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000321', 'c2000000-0000-4000-8000-00000000000a',
                                               null, 'cash', null, null, true) $$,
                 '42501', null, 'cle de service sans auteur : refus');
select throws_ok($$ select public.record_tender('c2000000-0000-4000-8000-000000000321', 'c2000000-0000-4000-8000-00000000000a',
                                               null, 'cash', null, 'c2000000-0000-4000-8000-000000000204', true) $$,
                 '42501', null, 'cle de service au nom du cuisinier (aucun droit d encaisser) : refus');
select is((public.record_tender('c2000000-0000-4000-8000-000000000321', 'c2000000-0000-4000-8000-00000000000a',
                                null, 'cash', null, 'c2000000-0000-4000-8000-000000000206', true) ->> 'inserted')::boolean,
          true, 'temoin : au nom du caissier, encaisse');
select is((public.record_tender('c2000000-0000-4000-8000-000000000322', 'c2000000-0000-4000-8000-00000000000a',
                                null, 'wave', null, 'c2000000-0000-4000-8000-000000000211', true,
                                p_reference => 'WAVE-C2-0322') ->> 'inserted')::boolean,
          true, 'temoin : au nom du serveur (borne), le mobile money passe');
reset role;

-- ------------------------------------------- F. search_path vide
select ok(exists (select 1 from pg_proc
                   where oid = 'public.record_refund(uuid,uuid,numeric,text,uuid,uuid,uuid)'::regprocedure
                     and 'search_path=""' = any (proconfig)),
          'record_refund : search_path vide');
select ok(exists (select 1 from pg_proc
                   where oid = 'public.close_table_session_if_settled(uuid,uuid,timestamptz,boolean)'::regprocedure
                     and 'search_path=""' = any (proconfig)),
          'close_table_session_if_settled : search_path vide');

select * from finish();
rollback;

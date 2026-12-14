-- Ordre du proprietaire 2026-12-05-1730 : le paiement mobile money se fait
-- HORS d'ATTABL ; la caisse choisit le portefeuille et recopie le numero de
-- reference genere par le telephone (migration
-- 20261212120000_reference_paiement_mobile_money.sql).
-- Decision du proprietaire du 2026-12-12 ("on va connecter le service, que ce
-- soit Stripe, que ce soit notre service") : la CARTE ne demande aucune
-- reference saisie a la main ; elle suit les especes.
-- Ordre 2026-12-05-1925 : une reference ne revient jamais (unicite permanente,
-- par restaurant et par moyen ; un remboursement n'y change rien). Exception,
-- decision ecrite du proprietaire du 2026-12-11 ("Meme table autorisee") :
-- les AUTRES commandes de la MEME session de table peuvent la reprendre.
-- Chaque regle a un temoin positif ET un temoin negatif.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(54);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('f1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'proprio-ref@test.local', 'x', now(), now()),
  ('f1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'chef-ref@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('f2000000-0000-4000-8000-00000000000a', 'ref-a', 'REF A', true, 'pro', 'active', 'XOF'),
       ('f2000000-0000-4000-8000-00000000000b', 'ref-b', 'REF B', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('f3000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a',
        'f1000000-0000-4000-8000-000000000001', 'proprio-ref@test.local', array['owner'], true),
       ('f3000000-0000-4000-8000-000000000002', 'f2000000-0000-4000-8000-00000000000a',
        'f1000000-0000-4000-8000-000000000002', 'chef-ref@test.local', array['chef'], true);

-- Session 1 : la table T7 aujourd'hui. Session 2 : la meme table un autre jour.
insert into public.table_sessions (id, tenant_id, table_number, status, opened_at, closed_at)
values ('f5000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 'T7',
        'open', now(), null),
       ('f5000000-0000-4000-8000-000000000002', 'f2000000-0000-4000-8000-00000000000a', 'T7',
        'closed', now() - interval '1 day', now() - interval '1 day' + interval '2 hours');

insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, session_id, table_number)
select ('f4000000-0000-4000-8000-0000000000' || lpad(g::text, 2, '0'))::uuid,
       'f2000000-0000-4000-8000-00000000000a', 'REF-' || g, 2000, 2000, 'served', 'pending', 0,
       case when g in (20, 21, 23, 24, 25, 26) then 'f5000000-0000-4000-8000-000000000001'::uuid
            when g = 22 then 'f5000000-0000-4000-8000-000000000002'::uuid end,
       case when g between 20 and 26 then 'T7' end
  from generate_series(1, 26) g;
-- Restaurant B : meme reference permise (une reference est propre a un restaurant).
insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('f3000000-0000-4000-8000-000000000003', 'f2000000-0000-4000-8000-00000000000b',
        'f1000000-0000-4000-8000-000000000001', 'proprio-ref@test.local', array['owner'], true);
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, tip_amount)
values ('f4000000-0000-4000-8000-0000000000b1', 'f2000000-0000-4000-8000-00000000000b',
        'REF-B1', 2000, 2000, 'served', 'pending', 0),
       ('f4000000-0000-4000-8000-0000000000b2', 'f2000000-0000-4000-8000-00000000000b',
        'REF-B2', 2000, 2000, 'served', 'pending', 0);

-- ---------------------------------------------------------------------------
-- Schema : colonne, contrainte de format, Moov Money dans les listes
-- ---------------------------------------------------------------------------
select has_column('public', 'payments', 'reference', 'payments.reference existe');
select col_is_null('public', 'payments', 'reference', 'payments.reference est nullable (historique intact)');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, reference)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000019', 100, 'wave', 'completed', 'bad ref!') $$,
  '23514', null, 'contrainte : une reference hors format est refusee meme en ecriture directe');
select lives_ok(
  $$ update public.orders set payment_method = 'moov_money' where id = 'f4000000-0000-4000-8000-000000000019' $$,
  'orders_payment_method_check accepte moov_money');
select throws_ok(
  $$ update public.orders set payment_method = 'bitcoin' where id = 'f4000000-0000-4000-8000-000000000019' $$,
  '23514', null, 'temoin negatif : un moyen inconnu reste refuse');
select lives_ok(
  $$ update public.tenants set enabled_payment_methods = array['cash', 'moov_money'] where id = 'f2000000-0000-4000-8000-00000000000b' $$,
  'un restaurant peut activer Moov Money');
insert into public.tenants (id, slug, name) values ('f2000000-0000-4000-8000-00000000000c', 'ref-c', 'REF C');
select ok(
  (select 'moov_money' = any (enabled_payment_methods) from public.tenants where slug = 'ref-c'),
  'un restaurant cree ensuite recoit Moov Money par defaut');
select ok(to_regprocedure('public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint)') is null,
  'l ancienne signature de record_tender (sans reference) n existe plus');
select ok(not has_function_privilege('anon', 'public.record_tender(uuid,uuid,bigint,text,uuid,uuid,boolean,bigint,text,bigint)', 'EXECUTE'),
  'anon ne peut pas appeler record_tender');

-- ---------------------------------------------------------------------------
-- Ordre des controles : le droit d'encaisser passe AVANT la reference
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave') $$,
  '42501', null, 'chef sans Encaisser et sans reference : refus de droit (42501), pas de format');

-- ---------------------------------------------------------------------------
-- Reference obligatoire pour le mobile money
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave') $$,
  '22023', 'Numero de reference de la transaction requis', 'Wave sans reference : refuse');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'moov_money', p_reference => '   ') $$,
  '22023', 'Numero de reference de la transaction requis', 'Moov Money avec une reference vide : refusee');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'orange_money', p_reference => 'AB1') $$,
  '22023', 'Numero de reference invalide', 'reference trop courte (3 caracteres) : refusee');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'mtn_momo', p_reference => 'REF 123!') $$,
  '22023', 'Numero de reference invalide', 'reference avec espace et ponctuation : refusee');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 1000, 'free_money', p_reference => repeat('A', 65)) $$,
  '22023', 'Numero de reference invalide', 'reference de 65 caracteres : refusee');
reset role;
select is((select count(*)::int from public.payments where order_id = 'f4000000-0000-4000-8000-000000000001'), 0,
  'aucun versement apres les refus');

-- Temoins positifs : reference nettoyee, Moov Money inscrit sur la commande.
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'wave', p_reference => '  MP-2412.05/A1_x  ') ->> 'inserted')::boolean, true,
  'Wave avec reference : encaisse');
select is((public.record_tender('f4000000-0000-4000-8000-000000000002', 'f2000000-0000-4000-8000-00000000000a',
             null, 'moov_money', p_reference => 'MOOV-0002') ->> 'inserted')::boolean, true,
  'Moov Money avec reference : encaisse');
reset role;
select is((select reference from public.payments where order_id = 'f4000000-0000-4000-8000-000000000001'),
  'MP-2412.05/A1_x', 'la reference est stockee sans les espaces autour');
select is((select payment_method from public.orders where id = 'f4000000-0000-4000-8000-000000000002')::text,
  'moov_money', 'commande soldee en Moov Money : moyen inscrit sur la commande');

-- ---------------------------------------------------------------------------
-- Especes : la reference est ignoree
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((public.record_tender('f4000000-0000-4000-8000-000000000003', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'cash') ->> 'inserted')::boolean, true, 'especes sans reference : encaisse');
select is((public.record_tender('f4000000-0000-4000-8000-000000000004', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'cash', p_reference => 'a ignorer !') ->> 'inserted')::boolean, true,
  'especes avec une saisie quelconque : encaisse, la saisie est ignoree');
reset role;
select is((select count(*)::int from public.payments
            where order_id in ('f4000000-0000-4000-8000-000000000003', 'f4000000-0000-4000-8000-000000000004')
              and reference is null), 2, 'especes : aucune reference stockee');

-- ---------------------------------------------------------------------------
-- Doublons
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000005', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave', p_reference => 'mp-2412.05/a1_X') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'meme moyen, meme reference (casse differente), autre commande : refuse');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-00000000000a', 500, 'wave', p_reference => 'MP-2412.05/A1_x') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'meme reference deux fois sur la meme commande : refuse');
select is((public.record_tender('f4000000-0000-4000-8000-000000000005', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'orange_money', p_reference => 'MP-2412.05/A1_x') ->> 'inserted')::boolean, true,
  'temoin : meme reference sur un AUTRE moyen : acceptee');
select is((public.record_tender('f4000000-0000-4000-8000-0000000000b1', 'f2000000-0000-4000-8000-00000000000b',
             1000, 'wave', p_reference => 'MP-2412.05/A1_x') ->> 'inserted')::boolean, true,
  'temoin : meme reference dans un AUTRE restaurant : acceptee');

-- "Meme table autorisee" (2026-12-11) : une table qui a commande en plusieurs
-- fois et paie en UN transfert reprend la reference sur ses autres commandes de
-- la MEME session ; partout ailleurs la reference reste unique.
select is((public.record_tender('f4000000-0000-4000-8000-000000000020', 'f2000000-0000-4000-8000-00000000000a',
             null, 'wave', p_reference => 'TABLE-T7-01') ->> 'inserted')::boolean, true,
  'table T7, commande 1 : encaissee');
select is((public.record_tender('f4000000-0000-4000-8000-000000000021', 'f2000000-0000-4000-8000-00000000000a',
             null, 'wave', p_reference => 'table-t7-01') ->> 'inserted')::boolean, true,
  'temoin positif : table T7, commande 2 de la MEME session, meme reference : acceptee');
select is((public.record_tender('f4000000-0000-4000-8000-000000000023', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'wave', p_reference => 'TABLE-T7-01') ->> 'inserted')::boolean, true,
  'table T7, commande 3 de la meme session : acceptee');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000023', 'f2000000-0000-4000-8000-00000000000a', 500, 'wave', p_reference => 'TABLE-T7-01') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'meme session mais MEME commande, deuxieme versement avec la reference : refuse');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000022', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave', p_reference => 'TABLE-T7-01') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'meme table T7, AUTRE session (un autre jour) : refusee');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000006', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave', p_reference => 'TABLE-T7-01') $$,
  '23505', null, 'la reference de la table T7 sur une commande SANS session : refusee');
-- Sens inverse (recontrole HAUT-1) : une reference deja servie sur une commande
-- SANS session (vente a emporter, commande 1) ne se reprend pas a table.
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000025', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave', p_reference => 'MP-2412.05/A1_x') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'reference deja servie SANS session, reprise par une commande AVEC session : refusee');
reset role;
-- Ligne existante dont la commande est introuvable pour ce restaurant (etat
-- fabrique, declencheurs coupes le temps de l'insertion) : elle bloque aussi.
set local session_replication_role = replica;
insert into public.payments (tenant_id, order_id, amount, method, status, reference, currency)
values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-0000000000b1', 100, 'wave',
        'completed', 'INTROUVABLE-01', 'XOF');
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000026', 'f2000000-0000-4000-8000-00000000000a', 1000, 'wave', p_reference => 'INTROUVABLE-01') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'reference deja servie sur une ligne sans commande retrouvee, reprise a table : refusee');
select is((public.record_tender('f4000000-0000-4000-8000-0000000000b2', 'f2000000-0000-4000-8000-00000000000b',
             1000, 'wave', p_reference => 'TABLE-T7-01') ->> 'inserted')::boolean, true,
  'temoin : la reference de la table T7 dans un AUTRE restaurant : acceptee');

-- Rejeu : la meme cle ne bute jamais sur sa propre reference.
select is((public.record_tender('f4000000-0000-4000-8000-000000000007', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'wave', 'f6000000-0000-4000-8000-000000000007', p_reference => 'WAVE-000777') ->> 'inserted')::boolean, true,
  'Wave avec reference et cle : encaissee');
select is((public.record_tender('f4000000-0000-4000-8000-000000000007', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'wave', 'f6000000-0000-4000-8000-000000000007', p_reference => 'WAVE-000777') ->> 'inserted')::boolean, false,
  'rejeu de la meme cle : aucun mouvement, aucune erreur de doublon');

-- Carte (decision du 2026-12-12) : aucune reference demandee ni stockee.
select is((public.record_tender('f4000000-0000-4000-8000-000000000013', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'card', 'f6000000-0000-4000-8000-000000000013') ->> 'inserted')::boolean, true,
  'temoin : carte sans reference : acceptee');
select is((public.record_tender('f4000000-0000-4000-8000-000000000014', 'f2000000-0000-4000-8000-00000000000a',
             1000, 'card', 'f6000000-0000-4000-8000-000000000014', p_reference => 'TPE 0001 !') ->> 'inserted')::boolean, true,
  'carte avec une reference envoyee quand meme (ancien client) : acceptee, reference ignoree');
select is((select count(*)::int from public.payments
            where order_id in ('f4000000-0000-4000-8000-000000000013', 'f4000000-0000-4000-8000-000000000014')
              and method = 'card' and reference is null), 2,
  'carte : aucune reference stockee');

-- Un remboursement ne libere pas la reference.
select is((public.record_tender('f4000000-0000-4000-8000-000000000008', 'f2000000-0000-4000-8000-00000000000a',
             null, 'wave', p_reference => 'ERREUR-0008') ->> 'inserted')::boolean, true,
  'encaissement saisi sur la mauvaise commande');
select ok(public.record_refund('f4000000-0000-4000-8000-000000000008', 'f2000000-0000-4000-8000-00000000000a',
            2000, 'wave') is not null, 'il est rembourse en entier');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000009', 'f2000000-0000-4000-8000-00000000000a', null, 'wave', p_reference => 'ERREUR-0008') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'doublon apres remboursement, autre commande : refuse');
select throws_ok(
  $$ select public.record_tender('f4000000-0000-4000-8000-000000000008', 'f2000000-0000-4000-8000-00000000000a', null, 'wave', p_reference => 'erreur-0008') $$,
  '23505', 'Ce numero de reference a deja servi pour un autre encaissement',
  'doublon apres remboursement, meme commande (casse differente) : refuse');

-- encaisser_commande (bouton Payer de la caisse) transmet la reference.
select throws_ok(
  $$ select public.encaisser_commande('f4000000-0000-4000-8000-000000000010', 'f2000000-0000-4000-8000-00000000000a', 'orange_money') $$,
  '22023', 'Numero de reference de la transaction requis', 'Payer en Orange Money sans reference : refuse');
select lives_ok(
  $$ select public.encaisser_commande('f4000000-0000-4000-8000-000000000015', 'f2000000-0000-4000-8000-00000000000a', 'card') $$,
  'temoin : Payer en carte sans reference : accepte');

-- Insertion directe (POST /rest/v1/payments, policy payments_tenant_insert) :
-- la reference est exigee aussi par ce chemin (contrainte payments_reference_required).
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000011', 500, 'wave', 'completed') $$,
  '23514', null, 'insertion directe Wave sans reference : refusee');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000011', 500, 'moov_money', 'completed') $$,
  '23514', null, 'insertion directe Moov Money sans reference : refusee');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000016', 500, 'card', 'completed') $$,
  'temoin : insertion directe carte sans reference : acceptee');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, reference)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000011', 500, 'wave', 'completed', 'DIRECT-0011') $$,
  'temoin positif : insertion directe Wave avec reference acceptee');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, reference)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000024', 500, 'wave', 'completed', 'TABLE-T7-01') $$,
  'insertion directe, autre commande de la meme session de table : acceptee');
select throws_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status, reference)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000012', 500, 'wave', 'completed', 'direct-0011') $$,
  '23505', null, 'insertion directe d''une reference deja saisie (casse differente) : refusee par le declencheur');
select lives_ok(
  $$ insert into public.payments (tenant_id, order_id, amount, method, status)
     values ('f2000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-000000000012', 500, 'cash', 'completed') $$,
  'temoin positif : insertion directe en especes sans reference acceptee');
reset role;

select * from finish();
rollback;

-- Journal des commandes supprimees (migration 20261231090000).
-- La base ecrit une ligne par restaurant et par suppression, avec l'auteur et de
-- quoi comprendre, sans donnee du client. Remise a zero et effacement d'un
-- restaurant : pas de ligne en plus, et rien ne casse.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(45);

\ir ../lot2_jeu_commun.sql

-- 11 a 18 : impayees de A, avec des donnees de client a ne jamais recopier.
insert into public.orders (id, tenant_id, order_number, subtotal, total, tip_amount, status, payment_status,
                           table_number, customer_name, customer_phone, delivery_address, room_number, notes, created_at)
select ('c2000000-0000-4000-8000-0000000003' || n)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'JC-' || n, 7500, 7500, 0, 'served', 'pending',
       'T9', 'Awa Secrete', '+22670000000', 'Rue Secrete', 'CH-SECRETE', 'note secrete',
       '2026-12-01 12:00+00'::timestamptz + make_interval(mins => n)
  from generate_series(11, 18) n;

-- Lignes "commande supprimee" d'un restaurant, lues sans RLS.
create function pg_temp.traces(p_t text) returns int language sql security definer as $f$
  select count(*)::int from public.audit_log
   where tenant_id = ('c2000000-0000-4000-8000-00000000000' || p_t)::uuid
     and action = 'delete' and entity_type = 'order';
$f$;
create function pg_temp.trace_de(p_n int) returns public.audit_log language sql security definer as $f$
  select a from public.audit_log a
   where a.entity_id = ('c2000000-0000-4000-8000-0000000003' || lpad(p_n::text, 2, '0'))::uuid and a.action = 'delete';
$f$;
create function pg_temp.membre(p_n text) returns void language sql as $f$
  select set_config('request.jwt.claims', format(
    '{"sub":"c2000000-0000-4000-8000-0000000001%s","role":"authenticated","email":"lot2-%s@test.local"}',
    p_n, p_n::int), true);
$f$;
grant execute on function pg_temp.membre(text) to authenticated;

-- ------------------------------------------------------------ Forme et droits
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc
            where oid = to_regprocedure('private.journaliser_commandes_supprimees()')),
          'fonction : security definer, search_path fixe');
select ok(not has_function_privilege('anon', to_regprocedure('private.journaliser_commandes_supprimees()'), 'EXECUTE')
          and not has_function_privilege('authenticated', to_regprocedure('private.journaliser_commandes_supprimees()'), 'EXECUTE'),
          'fonction : ni anon ni authenticated ne l executent');
select ok(has_function_privilege('service_role', 'public.reset_tenant_data(uuid, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.reset_tenant_data(uuid, text)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'public.reset_tenant_data(uuid, text)', 'EXECUTE'),
          'reset_tenant_data : reservee au service');
select ok((select prosecdef and proconfig = array['search_path=public'] from pg_proc
            where oid = 'public.reset_tenant_data(uuid, text)'::regprocedure),
          'reset_tenant_data : security definer, search_path fixe');
select is(pg_temp.traces('a'), 0, 'depart : aucune ligne');

-- ------------------------------------------------ Gerant, suppression directe
set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000311';
reset role;
select ok(not exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000311'),
          'gerant : la commande impayee est supprimee');
select is(pg_temp.traces('a'), 1, 'gerant : une ligne exactement');
select is((select row(t.user_id, t.user_email, t.user_role)::text from pg_temp.trace_de(11) t),
          '(c2000000-0000-4000-8000-000000000102,lot2-2@test.local,manager)',
          'gerant : auteur, e-mail et poste');
select is((select t.old_data from pg_temp.trace_de(11) t),
          jsonb_build_object(
            'orderIds', jsonb_build_array('c2000000-0000-4000-8000-000000000311'),
            'orders', jsonb_build_array(jsonb_build_object(
              'id', 'c2000000-0000-4000-8000-000000000311', 'order_number', 'JC-11', 'status', 'served',
              'payment_status', 'pending', 'total', 7500, 'tip_amount', 0, 'paid_at', null,
              'table_number', 'T9', 'created_at', '2026-12-01 12:11+00'::timestamptz))),
          'contenu exact : numero, montant, statut, table, date');
select ok((select t::text !~* 'secrete|22670000000' from pg_temp.trace_de(11) t),
          'contenu : aucune donnee du client');

-- --------------------------------------------------------------- Proprietaire
set local role authenticated;
select pg_temp.membre('01');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000312';
reset role;
select is(pg_temp.traces('a'), 2, 'proprietaire : une ligne de plus');
select is((select t.user_role from pg_temp.trace_de(12) t), 'owner', 'proprietaire : poste ecrit');

-- ---------------------------------------------------------------- Les refus
set local role authenticated;
select pg_temp.membre('06');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000313';
reset role;
select ok(exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000313'),
          'caissier : rien n est supprime');
select is(pg_temp.traces('a'), 2, 'caissier refuse : aucune ligne');

set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id in ('c2000000-0000-4000-8000-000000000306', 'c2000000-0000-4000-8000-000000000301');
reset role;
select is((select count(*)::int from public.orders
            where id in ('c2000000-0000-4000-8000-000000000306', 'c2000000-0000-4000-8000-000000000301')), 2,
          'commande payee, commande avec acompte : rien n est supprime');
select is(pg_temp.traces('a'), 2, 'commande payee refusee : aucune ligne');

set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000309';
reset role;
select is(pg_temp.traces('a') + pg_temp.traces('b'), 2, 'commande d un autre restaurant : aucune ligne');

-- Visiteur sans compte : refuse par les droits, meme avec le reglage de session.
set local request.jwt.claims = '{"role":"anon"}';
set local role anon;
select throws_ok($$ delete from public.orders where id = 'c2000000-0000-4000-8000-000000000313' $$, '42501', null,
                 'anon : suppression refusee');
select throws_ok($$ select public.reset_tenant_data('c2000000-0000-4000-8000-00000000000a', 'orders') $$, '42501', null,
                 'anon : remise a zero refusee');
reset role;
select is(pg_temp.traces('a'), 2, 'anon refuse : aucune ligne');

-- -------------- Voie de l'application : un DELETE groupe, session du membre
set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id in ('c2000000-0000-4000-8000-000000000314', 'c2000000-0000-4000-8000-000000000315',
                                       'c2000000-0000-4000-8000-000000000306');
reset role;
select is(pg_temp.traces('a'), 3, 'suppression groupee : une seule ligne');
select is((select old_data -> 'orderIds' from public.audit_log
            where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and action = 'delete' and entity_id is null),
          '["c2000000-0000-4000-8000-000000000314", "c2000000-0000-4000-8000-000000000315"]'::jsonb,
          'suppression groupee : les commandes parties, pas celle qui est restee');

-- ----------------------------------------------------- Transaction annulee
savepoint annulee;
set local role authenticated;
select pg_temp.membre('02');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000316';
reset role;
select pg_temp.traces('a') as pendant \gset
rollback to savepoint annulee;
select is(:pendant, 4, 'temoin : la ligne existe avant l annulation');
select is(pg_temp.traces('a'), 3, 'transaction annulee : la ligne part avec elle');
select ok(exists (select 1 from public.orders where id = 'c2000000-0000-4000-8000-000000000316'),
          'transaction annulee : la commande est revenue');

-- ---------------------------------------- Le journal est hors de portee
set local role authenticated;
select pg_temp.membre('01');
select throws_ok($$ insert into public.audit_log (tenant_id, action, entity_type)
                    values ('c2000000-0000-4000-8000-00000000000a', 'delete', 'order') $$,
                 '42501', null, 'proprietaire : n ecrit pas dans le journal');
select throws_ok($$ update public.audit_log set old_data = null $$, '42501', null,
                 'proprietaire : ne modifie pas le journal');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'proprietaire : n efface pas le journal');
select throws_ok($$ select private.journaliser('c2000000-0000-4000-8000-00000000000a', 'delete', 'order', null, null) $$,
                 '42501', null, 'proprietaire : n appelle pas la fonction du journal');
select is((select count(*)::int from public.audit_log where action = 'delete'), 3, 'proprietaire : lit ses 3 lignes');
select pg_temp.membre('21');
select is((select count(*)::int from public.audit_log), 0, 'proprietaire d un autre restaurant : n en voit aucune');

-- Un membre connecte ne prend pas la sortie reservee a la remise a zero.
select pg_temp.membre('02');
select set_config('attabl.remise_a_zero', 'on', true);
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000317';
select set_config('attabl.remise_a_zero', '', true);
reset role;
select is(pg_temp.traces('a'), 4, 'membre connecte : la ligne est ecrite malgre le reglage de session');

-- ----------------------------------------------------- Service, sans session
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000318';
reset role;
select ok((select t.id is not null and t.user_id is null and t.user_email is null from pg_temp.trace_de(18) t),
          'service : une ligne, sans auteur');

-- Un role de jeton autre que le service ne prend pas la sortie de la remise a zero.
savepoint sortie;
set local request.jwt.claims = '{"role":"anon"}';
select set_config('attabl.remise_a_zero', 'on', true);
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000313';
select pg_temp.traces('a') as autre_role \gset
rollback to savepoint sortie;
select is(:autre_role, 6, 'role de jeton inattendu : la ligne est ecrite malgre le reglage');

-- Une suppression qui touche deux restaurants : une ligne chacun, sans melange.
savepoint deux;
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
delete from public.orders where id in ('c2000000-0000-4000-8000-000000000313', 'c2000000-0000-4000-8000-000000000309');
reset role;
select pg_temp.traces('a') as deux_a, pg_temp.traces('b') as deux_b,
       coalesce((pg_temp.trace_de(13)).tenant_id = 'c2000000-0000-4000-8000-00000000000a'
       and (pg_temp.trace_de(9)).tenant_id = 'c2000000-0000-4000-8000-00000000000b'
       and (pg_temp.trace_de(9)).old_data -> 'orderIds' = '["c2000000-0000-4000-8000-000000000309"]', false) as bien_ranges \gset
rollback to savepoint deux;
select is(array[:deux_a, :deux_b], array[6, 1], 'deux restaurants : une ligne chacun');
select ok(:'bien_ranges'::boolean, 'deux restaurants : chacun ses commandes');

-- ------------------------------------------------------------ Remise a zero
-- Remise a zero des commandes seules, jeton absent (connexion directe).
savepoint commandes;
set local request.jwt.claims = '';
select (public.reset_tenant_data('c2000000-0000-4000-8000-00000000000a', 'orders') ->> 'orders_deleted')::int as videes,
       pg_temp.traces('a') as trace_videes \gset
select count(*) as restent from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000a' \gset
rollback to savepoint commandes;
select ok(:videes > 0 and :restent = 0, 'remise a zero des commandes : passe');
select is(:trace_videes, 5, 'remise a zero des commandes : aucune ligne en plus');

-- Un jeton de service dont sub n'est pas un uuid ne bloque ni elle ni l'effacement.
set local request.jwt.claims = '{"role":"service_role","sub":"service_role"}';
set local role service_role;
select is((public.reset_tenant_data('c2000000-0000-4000-8000-00000000000a', 'statistics') ->> 'orders_deleted')::int, 4,
          'remise a zero des statistiques : passe');
select ok((public.reset_tenant_data('c2000000-0000-4000-8000-00000000000a', 'all') ->> 'orders_deleted')::int > 0,
          'remise a zero complete : passe');
reset role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(pg_temp.traces('a'), 5, 'remise a zero : aucune ligne en plus de celle de la route');
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000319', 'c2000000-0000-4000-8000-00000000000a', 'JC-19', 1, 1, 'pending', 'pending');
delete from public.orders where id = 'c2000000-0000-4000-8000-000000000319';
select is(pg_temp.traces('a'), 6, 'apres la remise a zero, dans la meme transaction : le journal reprend');

-- -------------------------------------------------- Effacement d'un restaurant
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
values ('c2000000-0000-4000-8000-000000000320', 'c2000000-0000-4000-8000-00000000000a', 'JC-20', 1, 1, 'pending', 'pending');
select public.autoriser_effacement_registre_stock(array['c2000000-0000-4000-8000-00000000000a']::uuid[], 'test') \g /dev/null
set local request.jwt.claims = '{"role":"service_role","sub":"service_role"}';
select lives_ok($$ delete from public.tenants where id = 'c2000000-0000-4000-8000-00000000000a' $$,
                'effacement d un restaurant : passe');
select is((select count(*)::int from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000a')
          + pg_temp.traces('a') + pg_temp.traces('b'), 0,
          'effacement : commandes et journal partis, rien chez le voisin');

select lives_ok($$ delete from public.orders where id = 'c2000000-0000-4000-8000-000000000999' $$,
                'suppression qui ne trouve rien : passe, sans ligne');

select * from finish();
rollback;

-- Lot 3 des roles, etape L3-B (20261206010000_roles_lot3_b_fin_interim, fin de
-- l'interim du lot 1), appliquee en production puis comprise dans
-- supabase/schema.sql (marqueur 20261206020000). Ce test verifie l'ETAT FINAL
-- de la base construite : il n'applique plus la migration lui-meme.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(10);

\ir ../lot2_jeu_commun.sql

insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000202', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('482913', extensions.gen_salt('bf', 4)));
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
select ('c2000000-0000-4000-8000-0000000003' || g)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L3B-' || g, 1000, 1000, 'pending', 'pending'
  from generate_series(40, 44) g;

-- Temoin : le gerant (Annuler en entier) annule directement, sans code.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000340' $$,
                'temoin : le gerant annule directement sans code');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select throws_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000341' $$,
                 '42501', null, 'apres L3-B : le caissier n annule plus par orders.pay seul');
select throws_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-00000000000a') $$,
                 '42501', null, 'apres L3-B : annuler_commande sans code refuse au caissier');
select is(public.annuler_commande('c2000000-0000-4000-8000-000000000341', 'c2000000-0000-4000-8000-00000000000a',
            (public.demander_autorisation('c2000000-0000-4000-8000-00000000000a', 'cancel',
               'c2000000-0000-4000-8000-000000000202', '482913',
               'c2000000-0000-4000-8000-000000000341') ->> 'autorisation_id')::uuid),
          true, 'apres L3-B : le caissier annule avec le code d un responsable');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select lives_ok($$ select public.annuler_commande('c2000000-0000-4000-8000-000000000342', 'c2000000-0000-4000-8000-00000000000a') $$,
                'apres L3-B : le gerant (Annuler en entier) annule sans code');
reset role;
update public.admin_users set permission_overrides = '{"orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select lives_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000343' $$,
                'apres L3-B : caissier a qui le proprietaire donne Annuler en entier : annule sans code');
reset role;

-- ---------------------------------------------------------------------------
-- Le RETOUR ARRIERE de L3-B, joue dans la transaction du test (annulee a la fin).
-- ---------------------------------------------------------------------------
update public.admin_users set permission_overrides = null
 where id = 'c2000000-0000-4000-8000-000000000206';
\ir ../../retour-arriere/20261206010000_roles_lot3_b_fin_interim.sql
select is((select md5(prosrc) from pg_catalog.pg_proc
            where oid = 'public.refuser_argent_sans_orders_pay()'::regprocedure),
          'f73382354098a6cb8c7993325d585439', 'retour : corps de L3-A restaure (empreinte d avant L3-B)');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select lives_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000344' $$,
                'retour : le caissier annule de nouveau par orders.pay seul (interim)');
reset role;
-- Temoin negatif de la garde du retour : rejoue sur un corps qui n'est plus
-- celui de L3-B, il refuse (la variable reste `refuse` : le \gset qui suit
-- l'inclusion echoue tant que la transaction est en echec).
\set etat_retour_rejoue refuse
savepoint retour_rejoue;
\ir ../../retour-arriere/20261206010000_roles_lot3_b_fin_interim.sql
select 'applique' as etat_retour_rejoue \gset
rollback to savepoint retour_rejoue;
select is(:'etat_retour_rejoue'::text, 'refuse'::text,
  'garde du retour : un corps different de celui de L3-B est refuse');
select is((select md5(prosrc) from pg_catalog.pg_proc
            where oid = 'public.refuser_argent_sans_orders_pay()'::regprocedure),
          'f73382354098a6cb8c7993325d585439', 'garde du retour : le corps en place est intact apres le refus');

select * from finish();
rollback;

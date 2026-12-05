-- Lot 3 des roles, etape L3-B (migration DIFFEREE, fin de l'interim du lot 1).
-- Le fichier supabase/migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql
-- est applique DANS la transaction du test (annulee a la fin) : la preuve de
-- son effet existe avant le jour ou il sera deplace dans supabase/migrations.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(6);

\ir ../lot2_jeu_commun.sql

insert into private.codes_responsables (admin_user_id, tenant_id, code_hash)
values ('c2000000-0000-4000-8000-000000000202', 'c2000000-0000-4000-8000-00000000000a',
        extensions.crypt('482913', extensions.gen_salt('bf', 4)));
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
select ('c2000000-0000-4000-8000-0000000003' || g)::uuid, 'c2000000-0000-4000-8000-00000000000a',
       'L3B-' || g, 1000, 1000, 'pending', 'pending'
  from generate_series(40, 43) g;

-- Avant L3-B : le caissier annule par `orders.pay` (temoin).
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106","role":"authenticated"}';
select lives_ok($$ update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000340' $$,
                'avant L3-B : le caissier annule sans code (interim)');
reset role;

\ir ../../migrations-differees/A_DATER_roles_lot3_b_fin_interim.sql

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

select * from finish();
rollback;

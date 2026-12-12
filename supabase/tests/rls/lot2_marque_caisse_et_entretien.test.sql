-- Lot 2 (V1, W1, W4) : la marque de caisse `orders.caisse_at` n'est posee que
-- par un geste de caisse d'un membre connecte, jamais par l'entretien.
--
-- POURQUOI CE TEST EXISTE. La politique de L2-B garde visible du caissier une
-- commande dont la marque est du jour. Si une ecriture d'entretien posait la
-- marque (anonymisation nocturne sous la cle de service, reprise de masse par
-- une migration), chaque nuit rouvrirait l'historique soldee a toute la
-- caisse : c'est le defaut V1 de la version 3, qui reposait sur `updated_at`.
-- Si un simple avancement de statut la posait (servir, livrer, par la table ou
-- par les vues de cuisine), un cuisinier qui termine de vieux tickets payes
-- les rouvrirait (W1). Et un membre ne doit pas pouvoir l'ecrire a la main (W4).
--
-- TEMOINS. L'annulation et l'encaissement posent la marque et la ligne reste
-- lisible : la marque fonctionne, son absence ailleurs n'est pas une panne.
--
-- Commandes ajoutees (restaurant A, sans serveur sauf mention) :
--   V91      soldee il y a 91 jours, avec nom de client, updated_at ancien
--   MASSE-*  100 soldees il y a 60 jours
--   W1-a..e  soldees il y a 30 jours, restees a 'ready' (W1-d servie par S1)
--   C-ANN, C-ENC  non soldees de la veille, servies par S2
-- Chaque ancienne a une ligne et un paiement saisi par la reception (07).

begin;
create extension if not exists pgtap with schema extensions;
-- Fixture : les fonctions d'aide de ce test (pg_temp, storage, migrations
-- rejouees) sont creees par postgres, qui ne donne plus EXECUTE a PUBLIC par
-- defaut depuis 20261212090000 (etat de la production). Rendu le temps de la
-- transaction seulement (rollback final).
alter default privileges for role postgres grant execute on functions to public;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(38);

-- Depuis L3-B (20261206010000), annuler n'est plus ouvert par `orders.pay` seul :
-- le proprietaire donne "Annuler" en entier au caissier (temoin de la section 1).
update public.admin_users set permission_overrides = '{"orders.cancel": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';

insert into public.orders (tenant_id, order_number, subtotal, total, status, payment_status, paid_at,
                           server_id, customer_name, created_at, updated_at)
select 'c2000000-0000-4000-8000-00000000000a'::uuid, x.num, 1000, 1000, x.statut, 'paid',
       (select debut from lot2_ref) - make_interval(days => x.age) + interval '1 hour',
       x.serveur, x.client,
       (select debut from lot2_ref) - make_interval(days => x.age),
       (select debut from lot2_ref) - make_interval(days => x.age)
  from (values ('V91', 91, 'delivered', null::uuid, 'Mme X'),
               ('W1-a', 30, 'ready', null::uuid, null),
               ('W1-b', 30, 'ready', null::uuid, null),
               ('W1-c', 30, 'ready', null::uuid, null),
               ('W1-d', 30, 'ready', 'c2000000-0000-4000-8000-000000000211'::uuid, null),
               ('W1-e', 30, 'ready', null::uuid, null)) as x(num, age, statut, serveur, client)
union all
select 'c2000000-0000-4000-8000-00000000000a'::uuid, 'MASSE-' || g, 1000, 1000, 'delivered', 'paid',
       (select debut from lot2_ref) - interval '60 days' + interval '1 hour', null, null,
       (select debut from lot2_ref) - interval '60 days', (select debut from lot2_ref) - interval '60 days'
  from generate_series(1, 100) g;

insert into public.orders (tenant_id, order_number, subtotal, total, tip_amount, status, payment_status, server_id, created_at)
select 'c2000000-0000-4000-8000-00000000000a', x.num, 1000, 1000, 0, 'pending', 'pending',
       'c2000000-0000-4000-8000-000000000212', (select debut from lot2_ref) - interval '1 day' + interval '2 hours'
  from (values ('C-ANN'), ('C-ENC')) as x(num);

insert into public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name, created_at)
select o.id, 'c2000000-0000-4000-8000-000000000611', 1, 1000, 'Plat', o.created_at
  from public.orders o where o.order_number = 'V91' or o.order_number like 'W1-%';
insert into public.payments (tenant_id, order_id, amount, method, status, created_by, created_at)
select o.tenant_id, o.id, 1000, 'cash', 'completed', 'c2000000-0000-4000-8000-000000000207', o.paid_at
  from public.orders o where o.order_number = 'V91' or o.order_number like 'W1-%';

-- Lecture complete d'une commande par le caissier : commande + lignes + paiements.
-- Identifiants des commandes ajoutees, lisibles sans passer par orders.
create temp table ids on commit drop as
select o.order_number as num, o.id from public.orders o where o.order_number = 'V91' or o.order_number like 'W1-%';
grant select on ids to authenticated;

create function pg_temp.lu_par_caisse(p_num text) returns text
language sql stable as $$
  select format('%s/%s/%s',
    (select count(*) from public.orders o where o.order_number = p_num),
    (select count(*) from public.order_items i
       join public.orders o on o.id = i.order_id where o.order_number = p_num),
    (select count(*) from public.payments p
      where p.order_id in (select o.id from public.orders o where o.order_number = p_num)));
$$;
-- Le compte des lignes et des paiements passe par une jointure sur orders,
-- elle-meme filtree : on compte donc aussi, sans jointure, par identifiant.
create function pg_temp.lignes_et_paiements_par_id(p_num text) returns text
language sql stable as $$
  select format('%s/%s',
    (select count(*) from public.order_items i where i.order_id = (select id from pg_temp.ids where num = p_num)),
    (select count(*) from public.payments p where p.order_id = (select id from pg_temp.ids where num = p_num)));
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.orders where order_number = 'V91'), 0::bigint,
  'avant : la commande soldee d''il y a 91 jours est invisible du caissier');

-- ===========================================================================
-- 1. Anonymisation nocturne sous service_role (retention.service.ts)
-- ===========================================================================
set local role service_role;
update public.orders
   set customer_name = null, customer_phone = null, delivery_address = null, notes = null
 where created_at < now() - interval '90 days'
   and (customer_name is not null or customer_phone is not null or delivery_address is not null or notes is not null);
reset role;
select is((select customer_name from public.orders where order_number = 'V91'), null,
  'anonymisation : la commande a bien ete reecrite (nom efface)');
select ok((select updated_at > created_at + interval '1 day' from public.orders where order_number = 'V91'),
  'anonymisation : updated_at a change');
select is((select caisse_at from public.orders where order_number = 'V91'), null,
  'anonymisation sous service_role : caisse_at reste nul');
set local role authenticated;
select is(pg_temp.lu_par_caisse('V91') || ' ' || pg_temp.lignes_et_paiements_par_id('V91'), '0/0/0 0/0',
  'apres anonymisation : le caissier ne lit ni la commande, ni ses lignes, ni ses paiements');

-- Temoin : le meme caissier annule la note impayee de la veille, il la lit.
update public.orders set status = 'cancelled' where order_number = 'C-ANN';
reset role;
select isnt((select caisse_at from public.orders where order_number = 'C-ANN'), null,
  'temoin : l''annulation par le caissier pose caisse_at');
set local role authenticated;
select is((select count(*) from public.orders where order_number = 'C-ANN'), 1::bigint,
  'temoin : la note annulee (soldee pour la caisse) reste lue grace a la marque');

-- ===========================================================================
-- 2. UPDATE de masse sous postgres (reprise ou migration)
-- ===========================================================================
reset role;
set local role postgres;
update public.orders set notes = 'reprise' where order_number like 'MASSE-%';
reset role;
select is((select count(*) from public.orders where order_number like 'MASSE-%' and notes = 'reprise'), 100::bigint,
  'masse : les 100 commandes anciennes ont ete reecrites sous postgres');
select is((select count(*) from public.orders where order_number like 'MASSE-%' and caisse_at is not null), 0::bigint,
  'masse : aucune marque posee');
set local role authenticated;
select is((select count(*) from public.orders where order_number like 'MASSE-%'), 0::bigint,
  'masse : le caissier n''en lit aucune');

-- ===========================================================================
-- 3. W1 : avancer le statut ne pose JAMAIS la marque
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
update public.kitchen_orders set status = 'delivered', served_at = now() where order_number = 'W1-a';
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000109"}';
update public.kitchen_orders set status = 'delivered', served_at = now() where order_number = 'W1-b';
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000110"}';
update public.kitchen_orders set status = 'delivered', served_at = now() where order_number = 'W1-c';
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
update public.orders set status = 'served' where order_number = 'W1-d';
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
update public.orders set status = 'delivered' where order_number = 'W1-e';

reset role;
select is((select status from public.orders where order_number = 'W1-a'), 'delivered',
  'W1 cuisinier : la commande passe delivered par la vue');
select is((select status from public.orders where order_number = 'W1-b'), 'delivered',
  'W1 barman : la commande passe delivered par la vue');
select is((select status from public.orders where order_number = 'W1-c'), 'delivered',
  'W1 equipier : la commande passe delivered par la vue');
select is((select status from public.orders where order_number = 'W1-d'), 'served',
  'W1 serveur : sa propre commande ancienne passe served par la table');
-- Le caissier ne VOIT deja plus cette commande soldee de 30 jours : son UPDATE
-- touche 0 ligne. Le cas reste utile : il prouve qu'un caissier ne peut pas
-- la rouvrir par un geste de statut.
select is((select status from public.orders where order_number = 'W1-e'), 'ready',
  'W1 caissier : la commande soldee de 30 jours est hors de sa portee, 0 ligne touchee');
select is((select count(*) from public.orders where order_number like 'W1-%' and caisse_at is not null), 0::bigint,
  'W1 : dans les cinq cas, caisse_at reste nul');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is(pg_temp.lu_par_caisse('W1-a') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-a'), '0/0/0 0/0', 'W1 cuisinier : le caissier ne lit ni commande, ni lignes, ni paiements');
select is(pg_temp.lu_par_caisse('W1-b') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-b'), '0/0/0 0/0', 'W1 barman : le caissier ne lit ni commande, ni lignes, ni paiements');
select is(pg_temp.lu_par_caisse('W1-c') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-c'), '0/0/0 0/0', 'W1 equipier : le caissier ne lit ni commande, ni lignes, ni paiements');
select is(pg_temp.lu_par_caisse('W1-d') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-d'), '0/0/0 0/0', 'W1 serveur : le caissier ne lit ni commande, ni lignes, ni paiements');
select is(pg_temp.lu_par_caisse('W1-e') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-e'), '0/0/0 0/0', 'W1 caissier : il ne lit ni commande, ni lignes, ni paiements');
-- Temoin des deux fonctions de lecture : le proprietaire (L1) lit tout de W1-a.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000101"}';
select is(pg_temp.lu_par_caisse('W1-a') || ' ' || pg_temp.lignes_et_paiements_par_id('W1-a'), '1/1/1 1/1',
  'temoin : sous le jeton du proprietaire, les memes lectures trouvent la commande, sa ligne et son paiement');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';

-- ===========================================================================
-- 4. Temoins positifs : annuler le jour meme, encaisser
-- ===========================================================================
update public.orders set status = 'cancelled' where id = 'c2000000-0000-4000-8000-000000000305';
select is(public.encaisser_commande((select id from public.orders where order_number = 'C-ENC'),
                                    'c2000000-0000-4000-8000-00000000000a', 'cash', 0) ->> 'paid',
  'true', 'temoin : le caissier encaisse la note de la veille');
reset role;
select isnt((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000305'), null,
  'temoin : annuler le jour meme une commande non soldee pose la marque');
select isnt((select caisse_at from public.orders where order_number = 'C-ENC'), null,
  'temoin : encaisser pose la marque');
set local role authenticated;
select is((select count(*) from public.orders
            where id = 'c2000000-0000-4000-8000-000000000305' or order_number = 'C-ENC'), 2::bigint,
  'temoin : les deux lignes restent lisibles du caissier');

-- ===========================================================================
-- 5. W4 : ecriture directe de caisse_at
-- ===========================================================================
-- Avec orders.pay : la requete passe, la valeur envoyee est IGNOREE.
select lives_ok($$update public.orders set caisse_at = '2000-01-01' where id = 'c2000000-0000-4000-8000-000000000302'$$,
  'caissier : ecrire caisse_at sur une commande sans marque ne leve rien');
select lives_ok($$update public.orders set caisse_at = '2000-01-01' where order_number = 'C-ANN'$$,
  'caissier : ecrire caisse_at sur une commande deja marquee ne leve rien');
reset role;
select is((select caisse_at from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), null,
  'caissier : la valeur envoyee est ignoree (reste nulle)');
select is((select caisse_at from public.orders where order_number = 'C-ANN'), now(),
  'caissier : la valeur envoyee est ignoree (l''ancienne marque est gardee)');
set local role authenticated;

-- Sans orders.pay : la garde d'argent leve 42501.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select throws_ok($$update public.orders set caisse_at = now() where id = 'c2000000-0000-4000-8000-000000000301'$$,
  '42501', null, 'serveur : ecrire caisse_at sur sa commande leve 42501');
-- Le cuisinier n'ecrit plus orders du tout (L2-B retire kitchen.track de la
-- politique UPDATE) : meme sans filtre, son UPDATE ne touche aucune ligne et
-- ne leve rien. L'effet est verifie juste apres : trois marques, pas une de plus.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select lives_ok($$update public.orders set caisse_at = now()$$,
  'cuisinier : ecrire caisse_at sans filtre ne touche aucune ligne (pas d''erreur, 0 ligne)');
reset role;
select is((select count(*) from public.orders where caisse_at is not null), 3::bigint,
  'apres les refus : seules les trois marques des gestes de caisse existent');
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000301' and caisse_at is null), 1::bigint,
  'serveur : la commande visee n''a pas de marque');

-- ===========================================================================
-- 6. Les vues de cuisine n'exposent pas caisse_at
-- ===========================================================================
select is((select count(*) from information_schema.columns
            where table_schema = 'public' and table_name in ('kitchen_orders', 'kitchen_order_items')
              and column_name = 'caisse_at'), 0::bigint,
  'vues de cuisine : aucune colonne caisse_at');
select is((select count(*) from information_schema.column_privileges
            where table_schema = 'public' and table_name in ('kitchen_orders', 'kitchen_order_items')
              and column_name = 'caisse_at'), 0::bigint,
  'vues de cuisine : aucun droit de colonne sur caisse_at');
select ok(has_column_privilege('authenticated', 'public.kitchen_orders', 'status', 'UPDATE'),
  'temoin : la lecture des droits de colonne voit bien UPDATE (status) sur kitchen_orders');
select ok(not has_column_privilege('anon', 'public.orders', 'caisse_at', 'SELECT'),
  'anon : aucun droit de lecture sur orders.caisse_at');

select * from finish();
rollback;

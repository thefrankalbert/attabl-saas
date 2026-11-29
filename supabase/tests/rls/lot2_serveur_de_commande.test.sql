-- Lot 2 (L2-B) : le serveur d'une commande ne se reecrit pas pour gagner une
-- lecture, et la caisse ne recoit pas la branche de salle.
--
-- POURQUOI CE TEST EXISTE. `orders.server_id` decide qui lit une commande hors
-- de la journee (branche de salle) et a qui "Mes ventes" l'attribue. C'etait
-- une colonne libre : un caissier se faisait chaque soir le serveur de toutes
-- les commandes du jour et gardait leur lecture a vie ; un serveur prenait la
-- commande d'un collegue (audit de securite S1). Et la branche de salle
-- s'ajoutait a la caisse : un poste de caisse lisait les commandes QR soldees
-- de la veille (audit de conformite, constat 1). Deux fermetures :
--   1. declencheur `trg_orders_serveur_garde` : sans reports.money
--      (settings.edit n'y suffit pas), on ne peut que prendre en charge une commande SANS
--      serveur, ni reglee ni annulee, pour sa propre ligne de membre ;
--   2. la branche de salle ne vaut pas pour qui a orders.pay en entier.
--
-- TEMOINS. Chaque refus a sa contrepartie : la prise en charge d'une commande
-- libre passe ; le gerant reaffecte ; la cle de service aussi ; le serveur S1
-- lit la commande QR de la veille que le caissier ne lit pas.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql (en-tete = tous les ids).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../appliquer_lot2_b.sql
\ir ../lot2_jeu_commun.sql

select plan(22);

-- QR : sans serveur, SOLDEE, creee une seconde avant le debut de la journee de
-- service (donc depuis moins de 24 heures, mais hors de la journee).
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, paid_at, created_at)
values ('c2000000-0000-4000-8000-000000000391', 'c2000000-0000-4000-8000-00000000000a', 'L2-QR', 1000, 1000,
        'delivered', 'paid', (select debut from lot2_ref) - interval '1 second',
        (select debut from lot2_ref) - interval '1 second');
-- Deux commandes libres du jour, que le caissier va tenter de s'approprier.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, created_at)
values ('c2000000-0000-4000-8000-000000000392', 'c2000000-0000-4000-8000-00000000000a', 'L2-92', 1000, 1000, 'pending', 'pending', now()),
       ('c2000000-0000-4000-8000-000000000393', 'c2000000-0000-4000-8000-00000000000a', 'L2-93', 1000, 1000, 'pending', 'pending', now());

set local role authenticated;

-- ===========================================================================
-- 1. La caisse ne recoit pas la branche de salle (conformite 1)
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000391'), 0::bigint,
  'caissier : la commande QR soldee d''avant sa journee (moins de 24 heures) n''est PAS lue');
select is((select count(*) from public.order_items oi join public.orders o on o.id = oi.order_id
            where o.order_number = 'L2-QR'), 0::bigint,
  'caissier : aucune ligne de cette commande non plus');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000391'), 1::bigint,
  'temoin : le serveur S1 lit cette commande QR (decision 2, 24 heures)');

-- ===========================================================================
-- 2. Appropriation de masse par un poste de caisse (S1)
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000206'
     where tenant_id = 'c2000000-0000-4000-8000-00000000000a'$$,
  '42501', null,
  'caissier : se faire le serveur de TOUTES les commandes lisibles est refuse (elles ont deja un serveur)');
-- Les commandes LIBRES, il peut les prendre en charge (c''est le geste de la
-- salle). Mais cela ne lui ouvre rien : la branche de salle ne vaut pas pour lui.
select lives_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000206'
     where id in ('c2000000-0000-4000-8000-000000000392', 'c2000000-0000-4000-8000-000000000393')$$,
  'caissier : prendre en charge deux commandes libres du jour passe (NULL vers soi)');
reset role;
select is((select count(*) from public.orders
            where id in ('c2000000-0000-4000-8000-000000000392', 'c2000000-0000-4000-8000-000000000393')
              and server_id = 'c2000000-0000-4000-8000-000000000206'), 2::bigint,
  'les deux commandes portent bien le caissier comme serveur');
-- Le lendemain : elles sont soldees et sorties de la journee de service.
update public.orders
   set payment_status = 'paid', status = 'delivered',
       paid_at = (select debut from lot2_ref) - interval '2 days',
       created_at = (select debut from lot2_ref) - interval '2 days'
 where id in ('c2000000-0000-4000-8000-000000000392', 'c2000000-0000-4000-8000-000000000393');
set local role authenticated;
select is((select count(*) from public.orders
            where id in ('c2000000-0000-4000-8000-000000000392', 'c2000000-0000-4000-8000-000000000393')), 0::bigint,
  'caissier : le lendemain, les commandes dont il s''est fait le serveur ne sont plus lues');
-- Temoin : S1, lui, garde la lecture de ses commandes anciennes (reports.own).
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000308'), 1::bigint,
  'temoin : le serveur S1 lit sa commande soldee d''il y a 10 jours (branche de salle, reports.own)');

-- ===========================================================================
-- 3. Un serveur ne prend pas la commande d'un collegue
-- ===========================================================================
-- 05 : a S2, du jour, sur la table de S1 (S1 la lit). 03 : sans serveur.
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211'
     where id = 'c2000000-0000-4000-8000-000000000305'$$,
  '42501', null, 'S1 : prendre la commande 05 de S2 est refuse');
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000212'
     where id = 'c2000000-0000-4000-8000-000000000303'$$,
  '42501', null, 'S1 : attribuer une commande libre a un COLLEGUE est refuse');
select throws_ok(
  $$update public.orders set server_id = null where id = 'c2000000-0000-4000-8000-000000000301'$$,
  '42501', null, 'S1 : se retirer de sa propre commande est refuse (seule la prise en charge passe)');
-- Sa ligne de membre d'un AUTRE restaurant ne compte pas : le proprietaire de B
-- (21) n'a aucune ligne dans A.
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000221'
     where id = 'c2000000-0000-4000-8000-000000000303'$$,
  '42501', null, 'S1 : une ligne de membre d''un autre restaurant est refusee');
-- Une commande libre mais DEJA SOLDEE (la QR de la veille, que S1 lit 24
-- heures) : s'en faire le serveur ne servirait qu'a en garder la lecture.
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211'
     where id = 'c2000000-0000-4000-8000-000000000391'$$,
  '42501', null, 'S1 : prendre en charge une commande libre deja soldee est refuse');
select lives_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211'
     where id = 'c2000000-0000-4000-8000-000000000303'$$,
  'temoin : S1 prend en charge la commande libre 03 (NULL vers soi)');
select lives_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211'
     where id = 'c2000000-0000-4000-8000-000000000303'$$,
  'temoin : reecrire son propre identifiant sans le changer passe (prise en charge rejouee)');
reset role;
select is((select server_id from public.orders where id = 'c2000000-0000-4000-8000-000000000305'),
  'c2000000-0000-4000-8000-000000000212'::uuid, 'la commande 05 est restee a S2');

-- ===========================================================================
-- 4. Temoins : qui a l'autorite reaffecte
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select lives_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000211'
     where id = 'c2000000-0000-4000-8000-000000000305'$$,
  'temoin : le gerant (reports.money) reaffecte la commande 05 a S1');
-- `settings.edit` SANS `reports.money` ne reaffecte pas : ce gerant-la se serait
-- attribue des commandes pour les lire par la branche de salle. Temoin : le
-- gerant normal (reports.money), juste au-dessus, reaffecte la meme commande.
reset role;
update public.admin_users set permission_overrides = '{"reports.money": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000202';
set local role authenticated;
select is(public.has_tenant_write_permission('c2000000-0000-4000-8000-00000000000a', 'settings.edit')
          and not public.has_tenant_write_permission('c2000000-0000-4000-8000-00000000000a', 'reports.money'),
  true, 'temoin : ce gerant a settings.edit et n''a plus reports.money');
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000202'
     where id = 'c2000000-0000-4000-8000-000000000305'$$,
  '42501', null, 'settings.edit sans reports.money : reaffecter server_id (a soi) est refuse');
select throws_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000212'
     where id = 'c2000000-0000-4000-8000-000000000301'$$,
  '42501', null, 'settings.edit sans reports.money : reaffecter server_id a un autre est refuse');
reset role;
update public.admin_users set permission_overrides = null
 where id = 'c2000000-0000-4000-8000-000000000202';
select lives_ok(
  $$update public.orders set server_id = 'c2000000-0000-4000-8000-000000000212'
     where id = 'c2000000-0000-4000-8000-000000000305'$$,
  'temoin : hors du role authenticated (cle de service, migration), aucune garde');
select is((select tgenabled::text from pg_trigger where tgname = 'trg_orders_serveur_garde'), 'O',
  'le declencheur trg_orders_serveur_garde existe et est actif');

select * from finish();
rollback;

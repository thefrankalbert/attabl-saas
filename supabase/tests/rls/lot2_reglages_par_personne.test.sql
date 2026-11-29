-- Lot 2 (L2-B) : les reglages PAR PERSONNE pilotent la lecture d'argent, pas
-- le poste seul.
--
-- POURQUOI CE TEST EXISTE. Les politiques de L2-B lisent les droits effectifs
-- (tenants_avec_droit, donc permission_overrides, niveau 'full', compte actif,
-- double authentification). Un repli sur le poste, ou sur l'appartenance au
-- restaurant, passerait le test par poste et ne se voit qu'ici :
--   1. un chef a qui le proprietaire active reports.money lit tout ;
--   2. un caissier prive de orders.pay mais avec reports.own lit ce qu'il a
--      servi et encaisse, rien de la journee des autres ;
--   3. orders.pay au niveau 'limited' (serveur, par defaut) n'ouvre rien ;
--   4. desactive, retire (deleted_at), ou facteur MFA verifie avec un jeton
--      aal1 : 0 ligne partout.
-- TEMOINS. Chaque cas est mesure dans les deux sens : le meme compte avant et
-- apres le reglage, ou un compte identique dans l'etat normal.
--
-- Jeu commun : supabase/tests/lot2_jeu_commun.sql.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
\ir ../appliquer_lot2_b.sql
\ir ../lot2_jeu_commun.sql

select plan(22);

\set comptes '(select format(''orders=%s lignes=%s paiements=%s notes=%s remises=%s ardoises=%s'', (select count(*) from public.orders), (select count(*) from public.order_items), (select count(*) from public.payments), (select count(*) from public.order_notes), (select count(*) from public.coupon_redemptions), (select count(*) from public.house_accounts)))'

-- Une commande ancienne et soldee SERVIE par le caissier (06), pour le cas 2.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status, paid_at, server_id, created_at)
values ('c2000000-0000-4000-8000-000000000381', 'c2000000-0000-4000-8000-00000000000a', 'L2-81', 1000, 1000,
        'delivered', 'paid', (select debut from lot2_ref) - interval '5 days' + interval '1 hour',
        'c2000000-0000-4000-8000-000000000206', (select debut from lot2_ref) - interval '5 days');

-- Trois gerants (L1 par leur poste) dans trois etats : desactive, retire, MFA.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('c2000000-0000-4000-8000-0000000001' || g)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'lot2-' || g || '@test.local', 'x', now(), now()
  from unnest(array['31', '32', '33']) g;
insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active, deleted_at)
values
  ('c2000000-0000-4000-8000-000000000231', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000131',
   'lot2-31@test.local', 'Gerant desactive', array['manager'], false, null),
  ('c2000000-0000-4000-8000-000000000232', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000132',
   'lot2-32@test.local', 'Gerant retire', array['manager'], true, now()),
  ('c2000000-0000-4000-8000-000000000233', 'c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-000000000133',
   'lot2-33@test.local', 'Gerant MFA', array['manager'], true, null);
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status)
values ('c2000000-0000-4000-8000-000000000733', 'c2000000-0000-4000-8000-000000000133', 'tel', 'totp', 'verified');

set local role authenticated;

-- ===========================================================================
-- 1. Chef avec reports.money active
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'temoin : le chef par defaut (L3) ne lit rien');

reset role;
update public.admin_users set permission_overrides = '{"reports.money": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000203';
set local role authenticated;
select is(:comptes, 'orders=9 lignes=8 paiements=4 notes=2 remises=1 ardoises=1',
  'chef avec reports.money : tout le restaurant A, comme le gerant');
select is((select count(*) from public.orders where tenant_id = 'c2000000-0000-4000-8000-00000000000b'), 0::bigint,
  'chef avec reports.money : toujours rien de B');

-- ===========================================================================
-- 2. Caissier sans orders.pay, avec reports.own
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
-- S1 : un poste de caisse reste a sa journee de service. La commande ancienne
-- et soldee dont il est le serveur (81) n'est PAS lue : la branche de salle ne
-- s'ajoute pas a la caisse. Temoin juste apres : sans orders.pay, il la lit.
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['01', '02', '03', '05', '07'],
  'caissier par defaut : journee et non soldees, PAS la commande ancienne dont il est le serveur (81)');

reset role;
update public.admin_users set permission_overrides = '{"orders.pay": false, "reports.own": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';
set local role authenticated;
-- Il garde orders.take : la commande sans serveur du jour (03) reste ouverte
-- par la regle des 24 heures (decision 2).
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['03', '81'],
  'caissier sans orders.pay : sa commande servie (81) et la sans serveur du jour, plus la journee des autres');
select set_eq($$select right(id::text, 2) from public.payments$$,
  array['01', '02'],
  'caissier sans orders.pay : les paiements qu''il a saisis (01, 02), rien d''autre');
select is((select count(*) from public.house_accounts), 0::bigint,
  'caissier sans orders.pay : plus d''ardoises (branche caisse fermee)');

reset role;
update public.admin_users set permission_overrides = '{"orders.pay": false, "orders.take": false, "reports.own": true}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';
set local role authenticated;
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['81'],
  'caissier sans orders.pay ni orders.take, avec reports.own : seulement la commande qu''il a servie');

-- ===========================================================================
-- 2 bis. "Ses propres ventes" (reports.own) decide de l'historique propre
-- ===========================================================================
-- Meme membre, memes postes, reports.own retire : il ne lit plus sa commande
-- ancienne (81) ni ses encaissements anciens (02), et get_my_sales le refuse.
-- Le paiement du jour (01) porte sur une commande qu'il ne lit pas : rien.
-- Temoin : avec reports.own (cas 2 ci-dessus), il lisait 81, 01 et 02.
reset role;
update public.admin_users set permission_overrides = '{"orders.pay": false, "reports.own": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000206';
set local role authenticated;
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['03'],
  'sans reports.own : la sans serveur du jour (orders.take), plus sa commande ancienne 81');
select is((select count(*) from public.payments), 0::bigint,
  'sans reports.own : aucun de ses encaissements, anciens ou non');
select throws_ok(
  $$select * from public.get_my_sales('c2000000-0000-4000-8000-00000000000a', now() - interval '30 days', now() + interval '1 day')$$,
  '42501', null, 'sans reports.own : get_my_sales refuse');

-- Le serveur S1 sans reports.own garde son travail en cours (sa commande du
-- jour 01, la sans serveur 03, sa table 05) et perd son historique (08, soldee
-- il y a 10 jours) et son encaissement ancien (03). Temoin : par defaut il lit
-- 08 (test lot2_lectures_argent_par_poste).
reset role;
update public.admin_users set permission_overrides = '{"reports.own": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000211';
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select set_eq($$select right(id::text, 2) from public.orders$$,
  array['01', '03', '05'],
  'serveur sans reports.own : son travail en cours, pas sa commande soldee ancienne (08)');
select set_eq($$select right(id::text, 2) from public.payments$$,
  array['01'],
  'serveur sans reports.own : le paiement de sa commande en cours, pas son encaissement ancien (03)');
reset role;
update public.admin_users set permission_overrides = null
 where id = 'c2000000-0000-4000-8000-000000000211';
set local role authenticated;

-- ===========================================================================
-- 3. orders.pay au niveau 'limited' n'ouvre rien (serveur S1, par defaut)
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000111"}';
select is(public.tenant_permission_level('c2000000-0000-4000-8000-00000000000a', 'orders.pay'), 'limited',
  'temoin : S1 a bien orders.pay, au niveau limited');
select is(private.journees_caisse(), '{}'::jsonb,
  'orders.pay limited : aucune journee de caisse');
select is((select count(*) from public.orders where id = 'c2000000-0000-4000-8000-000000000302'), 0::bigint,
  'orders.pay limited : la commande du jour de S2 n''est pas lue (la caisse la lirait)');
select is((select count(*) from public.house_accounts), 0::bigint,
  'orders.pay limited : pas d''ardoises');

-- ===========================================================================
-- 4. Desactive, retire, MFA non satisfaite : 0 ligne
-- ===========================================================================
-- Temoin commun : le gerant actif du jeu commun (meme poste) lit tout.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102"}';
select is(:comptes, 'orders=9 lignes=8 paiements=4 notes=2 remises=1 ardoises=1',
  'temoin : un gerant actif lit tout le restaurant A (9 commandes, la 81 sans ligne)');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000131"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'gerant desactive (is_active false) : 0 ligne');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000132"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'gerant retire (deleted_at) : 0 ligne');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000133","aal":"aal1"}';
select is(:comptes, 'orders=0 lignes=0 paiements=0 notes=0 remises=0 ardoises=0',
  'gerant avec facteur MFA verifie et jeton aal1 : 0 ligne');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000133","aal":"aal2"}';
select is(:comptes, 'orders=9 lignes=8 paiements=4 notes=2 remises=1 ardoises=1',
  'temoin : le meme gerant avec un jeton aal2 lit tout le restaurant A');

select * from finish();
rollback;

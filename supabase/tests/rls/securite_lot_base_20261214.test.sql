-- Audit securite du 2026-12-13, lot "base" : constats L3-B1, L3-B2, L1-B2,
-- L1-B3, L1-B4, L1-B5 et bornes de l'espace `logos`.
-- Migration 20261214120000_securite_lot_base.sql.
--
-- Chaque refus a son temoin positif. Sans la migration, les assertions
-- marquees "(avant: ...)" echouent. La migration est REJOUEE plus bas (elle
-- est idempotente) apres avoir pose un schema `storage` minimal : c'est ce qui
-- exerce le bloc `logos` sur le banc de la CI, qui n'a pas de schema storage.
--
-- Execution: scripts/run-pgtap.sh --local (ou --db-url)

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(56);

-- ---------------------------------------------------------------------------
-- Donnees : restaurant A (proprietaire, membre retire mais reste actif,
-- gerant protege par double authentification), restaurant B (son
-- proprietaire). Ecrites par le proprietaire de la base, hors RLS.
-- ---------------------------------------------------------------------------
insert into public.tenants (id, slug, name, is_active, currency, subscription_plan, subscription_status) values
  ('ba5e0000-0000-4000-8000-00000000000a', 'base-a', 'Base A', true, 'XOF', 'business', 'active'),
  ('ba5e0000-0000-4000-8000-00000000000b', 'base-b', 'Base B', true, 'XOF', 'business', 'active');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('ba5e0000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', e, 'x', now(), now()
from (values (1, 'patron@base.test'), (2, 'retire@base.test'), (4, 'protege@base.test'),
             (5, 'patron-b@base.test')) v(n, e);

insert into public.admin_users (id, user_id, tenant_id, email, postes, is_active, deleted_at) values
  ('ba5e0000-0000-4000-8000-000000000201', 'ba5e0000-0000-4000-8000-000000000101', 'ba5e0000-0000-4000-8000-00000000000a', 'patron@base.test', array['owner'], true, null),
  ('ba5e0000-0000-4000-8000-000000000202', 'ba5e0000-0000-4000-8000-000000000102', 'ba5e0000-0000-4000-8000-00000000000a', 'retire@base.test', array['manager'], true, now()),
  ('ba5e0000-0000-4000-8000-000000000204', 'ba5e0000-0000-4000-8000-000000000104', 'ba5e0000-0000-4000-8000-00000000000a', 'protege@base.test', array['manager'], true, null),
  ('ba5e0000-0000-4000-8000-000000000205', 'ba5e0000-0000-4000-8000-000000000105', 'ba5e0000-0000-4000-8000-00000000000b', 'patron-b@base.test', array['owner'], true, null);

-- Le gerant "protege" a un facteur verifie : sans `aal2`, la double
-- authentification n'est pas satisfaite.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status)
values ('ba5e0000-0000-4000-8000-000000000304', 'ba5e0000-0000-4000-8000-000000000104', 'tel', 'totp', 'verified');

insert into public.categories (id, tenant_id, name) values
  ('ba5e0000-0000-4000-8000-00000000c00a', 'ba5e0000-0000-4000-8000-00000000000a', 'Plats'),
  ('ba5e0000-0000-4000-8000-00000000c00b', 'ba5e0000-0000-4000-8000-00000000000b', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price) values
  ('ba5e0000-0000-4000-8000-00000000d00a', 'ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000c00a', 'Poulet', 5000),
  ('ba5e0000-0000-4000-8000-00000000d00b', 'ba5e0000-0000-4000-8000-00000000000b', 'ba5e0000-0000-4000-8000-00000000c00b', 'Poisson', 5000);
insert into public.ingredients (id, tenant_id, name) values
  ('ba5e0000-0000-4000-8000-00000000e00a', 'ba5e0000-0000-4000-8000-00000000000a', 'Riz'),
  ('ba5e0000-0000-4000-8000-00000000e01a', 'ba5e0000-0000-4000-8000-00000000000a', 'Huile'),
  ('ba5e0000-0000-4000-8000-00000000e00b', 'ba5e0000-0000-4000-8000-00000000000b', 'Mil');

insert into public.orders (id, tenant_id, service_type, order_number, subtotal, tax_amount, total, status, payment_status) values
  ('ba5e0000-0000-4000-8000-00000000f001', 'ba5e0000-0000-4000-8000-00000000000a', 'takeaway', 'BASE-1', 5000, 900, 5000, 'served', 'paid'),
  ('ba5e0000-0000-4000-8000-00000000f002', 'ba5e0000-0000-4000-8000-00000000000a', 'takeaway', 'BASE-2', 5000, 0, 5000, 'pending', 'pending');

insert into public.qr_designs (tenant_id, name, config)
values ('ba5e0000-0000-4000-8000-00000000000a', 'Modele', '{}');
insert into public.ai_credits_ledger (tenant_id, delta, reason)
values ('ba5e0000-0000-4000-8000-00000000000a', 5, 'monthly_grant');
insert into public.user_sessions (user_id, tenant_id, ip_address, user_agent) values
  ('ba5e0000-0000-4000-8000-000000000201', 'ba5e0000-0000-4000-8000-00000000000a', '10.0.0.1', 'patron'),
  ('ba5e0000-0000-4000-8000-000000000202', 'ba5e0000-0000-4000-8000-00000000000a', '10.0.0.2', 'retire');
insert into public.reminders (tenant_id, rule, subject_key, recipient_id) values
  ('ba5e0000-0000-4000-8000-00000000000a', 'weekly_coach', 'semaine-1', 'ba5e0000-0000-4000-8000-000000000201'),
  ('ba5e0000-0000-4000-8000-00000000000a', 'weekly_coach', 'semaine-1', 'ba5e0000-0000-4000-8000-000000000202'),
  ('ba5e0000-0000-4000-8000-00000000000a', 'weekly_coach', 'semaine-1', 'ba5e0000-0000-4000-8000-000000000204');
insert into public.order_mutation_requests (client_request_id, tenant_id)
values ('ba5e0000-0000-4000-8000-00000000a001', 'ba5e0000-0000-4000-8000-00000000000a');
insert into public.notifications (tenant_id, user_id, title) values
  ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-000000000101', 'Pour le patron'),
  ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-000000000102', 'Pour le retire');

-- ===========================================================================
-- L3-B1 : la TVA d'une commande ne se reecrit plus apres sa creation
-- ===========================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000101","role":"authenticated"}';
select throws_ok(
  $$update public.orders set tax_amount = 0 where id = 'ba5e0000-0000-4000-8000-00000000f001'$$,
  '42501', null,
  'L3-B1: meme le proprietaire ne reecrit pas la TVA d une commande (avant: accepte)');
select lives_ok(
  $$update public.orders set notes = 'client habitue' where id = 'ba5e0000-0000-4000-8000-00000000f001'$$,
  'L3-B1 temoin: une colonne hors montant se modifie toujours');
select throws_ok(
  $$update public.orders set total = 1 where id = 'ba5e0000-0000-4000-8000-00000000f001'$$,
  '42501', null,
  'L3-B1 temoin: la garde d origine (total) tient toujours');
reset role;
select is((select tax_amount::numeric from public.orders where id = 'ba5e0000-0000-4000-8000-00000000f001'),
  900::numeric, 'L3-B1: la TVA est inchangee (effet)');

-- ===========================================================================
-- L3-B2 : liste fermee des moyens de paiement
-- ===========================================================================
select ok(
  (select convalidated from pg_constraint
    where conrelid = 'public.payments'::regclass and conname = 'payments_method_check'),
  'L3-B2: la contrainte payments_method_check existe et est VALIDEE (avant: absente)');
select throws_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status, reference)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000f002', 1000, 'nimporte', 'completed', 'REF-0001')$$,
  '23514', null,
  'L3-B2: un moyen inconnu est refuse, meme par le proprietaire de la base (avant: accepte)');
select throws_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000f001', 1000, 'nimporte', 'refunded')$$,
  '23514', null,
  'L3-B2: un remboursement (chemin record_refund) avec un moyen inconnu est refuse (avant: accepte)');
select lives_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000f002', 1000, 'cash', 'completed')$$,
  'L3-B2 temoin: un versement en especes passe');
select lives_ok(
  $$insert into public.payments (tenant_id, order_id, amount, method, status, reference)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000f002', 1000, 'moov_money', 'completed', 'DCABCD1234')$$,
  'L3-B2 temoin: un moyen de la liste (moov_money, le dernier ajoute) passe');

-- ===========================================================================
-- L1-B3 : anon n'a plus aucun droit sur les tables sensibles
-- ===========================================================================
select is(
  array(select t from unnest(array[
    'payments', 'house_accounts', 'user_sessions', 'notifications', 'settings',
    'suppliers', 'ingredients', 'recipes', 'stock_counts', 'stock_count_lines',
    'table_sessions', 'table_assignments', 'order_notes', 'order_mutation_requests',
    'coupon_redemptions', 'ai_credits_ledger', 'ai_photo_credits', 'dish_photo_drafts',
    'onboarding_progress', 'user_preferences', 'qr_designs', 'tenant_supports',
    'newsletter_subscriber', 'stock_alert_notifications']) as t
        where has_table_privilege('anon', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE')),
  '{}'::text[],
  'L1-B3: anon n a plus aucun droit sur les 24 tables sensibles (avant: SELECT)');
select ok(has_table_privilege('anon', 'public.item_suggestions', 'SELECT'),
  'L1-B3 temoin: item_suggestions reste lisible (lue par le panier du site public)');
select ok(has_table_privilege('anon', 'public.restaurant_groups', 'SELECT'),
  'L1-B3 temoin: restaurant_groups reste lisible (lue par une politique de tenants)');

set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
select throws_ok($$select count(*) from public.payments$$, '42501', null,
  'L1-B3: la cle publique ne lit plus le registre des paiements (avant: 0 ligne, sans refus)');
select lives_ok($$select count(*) from public.tenants$$,
  'L1-B3 temoin: le site public lit toujours tenants (sous-requete restaurant_groups)');
select lives_ok($$select count(*) from public.menu_items$$,
  'L1-B3 temoin: le site public lit toujours la carte');
reset role;

-- ===========================================================================
-- L1-B4 : politiques par le helper (membre actif, non retire, double auth)
-- ===========================================================================
-- Membre RETIRE (deleted_at) mais reste is_active.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000102","role":"authenticated"}';
select is((select count(*)::int from public.qr_designs), 0,
  'L1-B4: un membre retire ne lit plus les modeles de QR (avant: 1)');
select is((select count(*)::int from public.ai_credits_ledger), 0,
  'L1-B4: un membre retire ne lit plus le registre de credits IA (avant: 1)');
select is((select count(*)::int from public.order_mutation_requests), 0,
  'L1-B4: un membre retire ne lit plus les demandes de mutation (avant: 1)');
select is((select count(*)::int from public.user_sessions), 0,
  'L1-B4: un membre retire ne lit plus ses sessions (avant: 1)');
select is((select count(*)::int from public.reminders), 0,
  'L1-B4: un membre retire ne lit plus ses rappels (avant: 1)');
select is((select count(*)::int from public.user_preferences), 0,
  'L1-B4: un membre retire ne lit plus ses preferences (avant: 1)');
select throws_ok(
  $$insert into public.reminder_preferences (admin_user_id, tenant_id, rule)
    values ('ba5e0000-0000-4000-8000-000000000202', 'ba5e0000-0000-4000-8000-00000000000a', 'weekly_coach')$$,
  '42501', null,
  'L1-B4: un membre retire ne pose plus de preference de rappel (avant: accepte)');
update public.notifications set read = true where user_id = 'ba5e0000-0000-4000-8000-000000000102';
reset role;
select is((select read from public.notifications where user_id = 'ba5e0000-0000-4000-8000-000000000102'),
  false, 'L1-B4: un membre retire ne modifie pas ses notifications (deja vrai avant: la RLS de admin_users masquait sa ligne)');

-- Proprietaire actif, sans facteur : temoins positifs.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000101","role":"authenticated"}';
select is((select count(*)::int from public.qr_designs), 1,
  'L1-B4 temoin: le proprietaire lit les modeles de QR');
select is((select count(*)::int from public.ai_credits_ledger), 1,
  'L1-B4 temoin: le proprietaire lit le registre de credits IA');
select is((select count(*)::int from public.order_mutation_requests), 1,
  'L1-B4 temoin: le proprietaire lit les demandes de mutation');
select is((select count(*)::int from public.user_sessions), 1,
  'L1-B4 temoin: le proprietaire lit SA session, et seulement la sienne');
select is((select count(*)::int from public.reminders), 1,
  'L1-B4 temoin: le proprietaire lit SON rappel, et seulement le sien');
select ok(exists(select 1 from public.user_preferences where user_id = 'ba5e0000-0000-4000-8000-000000000201'),
  'L1-B4 temoin: le proprietaire lit ses preferences');
select lives_ok(
  $$insert into public.reminder_preferences (admin_user_id, tenant_id, rule)
    values ('ba5e0000-0000-4000-8000-000000000201', 'ba5e0000-0000-4000-8000-00000000000a', 'weekly_coach')$$,
  'L1-B4 temoin: le proprietaire pose sa preference de rappel');
select throws_ok(
  $$insert into public.reminder_preferences (admin_user_id, tenant_id, rule)
    values ('ba5e0000-0000-4000-8000-000000000201', 'ba5e0000-0000-4000-8000-00000000000b', 'order_not_started')$$,
  '42501', null,
  'L1-B4: sa ligne membre de A ne pose pas de preference dans B (couplage conserve)');
select is((select count(*)::int from public.reminder_preferences), 1,
  'L1-B4 temoin: le proprietaire relit sa preference');
update public.notifications set read = true where user_id = 'ba5e0000-0000-4000-8000-000000000101';
reset role;
select is((select read from public.notifications where user_id = 'ba5e0000-0000-4000-8000-000000000101'),
  true, 'L1-B4 temoin: le proprietaire marque sa notification lue');

-- Gerant protege par double authentification : aal1 puis aal2.
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.qr_designs), 0,
  'L1-B4: sans la double authentification, pas de modeles de QR (avant: 1)');
select is((select count(*)::int from public.reminders), 0,
  'L1-B4: sans la double authentification, pas de rappels (avant: 1)');
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000104","role":"authenticated","aal":"aal2"}';
select is((select count(*)::int from public.qr_designs), 1,
  'L1-B4 temoin: double authentification passee, les modeles de QR reviennent');
select is((select count(*)::int from public.reminders), 1,
  'L1-B4 temoin: double authentification passee, son rappel revient');
reset role;

-- ===========================================================================
-- L1-B5 : une recette reste dans son restaurant
-- ===========================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ba5e0000-0000-4000-8000-000000000101","role":"authenticated"}';
select throws_ok(
  $$insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000d00a',
            'ba5e0000-0000-4000-8000-00000000e00b', 1)$$,
  '23503', null,
  'L1-B5: une recette de A ne pointe pas l ingredient de B (avant: acceptee)');
select throws_ok(
  $$insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000d00b',
            'ba5e0000-0000-4000-8000-00000000e00a', 1)$$,
  '23503', null,
  'L1-B5: une recette de A ne pointe pas le plat de B');
select lives_ok(
  $$insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
    values ('ba5e0000-0000-4000-8000-00000000000a', 'ba5e0000-0000-4000-8000-00000000d00a',
            'ba5e0000-0000-4000-8000-00000000e00a', 1)$$,
  'L1-B5 temoin: une recette de A avec un ingredient de A passe');
select throws_ok(
  $$update public.recipes set ingredient_id = 'ba5e0000-0000-4000-8000-00000000e00b'
     where menu_item_id = 'ba5e0000-0000-4000-8000-00000000d00a'$$,
  '23503', null,
  'L1-B5: on ne redirige pas une recette vers l ingredient de B par modification');
select lives_ok(
  $$update public.recipes set ingredient_id = 'ba5e0000-0000-4000-8000-00000000e01a'
     where menu_item_id = 'ba5e0000-0000-4000-8000-00000000d00a'$$,
  'L1-B5 temoin: on change pour un autre ingredient de A');
reset role;
select ok(
  coalesce((select not p.prosecdef from pg_proc p
              where p.oid = to_regprocedure('public.enforce_recipe_same_tenant()')), false),
  'L1-B5: le declencheur est SECURITY INVOKER');

-- ===========================================================================
-- L1-B8 : le suivi de commande public coupe les notes du convive apres 24 h
-- ===========================================================================
insert into public.orders (id, tenant_id, service_type, order_number, subtotal, total, status, payment_status, created_at) values
  ('ba5e0000-0000-4000-8000-00000000f003', 'ba5e0000-0000-4000-8000-00000000000a', 'takeaway', 'BASE-3', 5000, 5000, 'served', 'paid', now() - interval '2 days');
insert into public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name, tenant_id, customer_notes) values
  ('ba5e0000-0000-4000-8000-00000000f001', 'ba5e0000-0000-4000-8000-00000000d00a', 1, 5000, 'Poulet', 'ba5e0000-0000-4000-8000-00000000000a', 'sans piment'),
  ('ba5e0000-0000-4000-8000-00000000f003', 'ba5e0000-0000-4000-8000-00000000d00a', 1, 5000, 'Poulet', 'ba5e0000-0000-4000-8000-00000000000a', 'allergie arachide');

set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
select is(
  public.get_orders_for_tracking('ba5e0000-0000-4000-8000-00000000000a',
    array['ba5e0000-0000-4000-8000-00000000f001']::uuid[]) -> 0 -> 'order_items' -> 0 ->> 'customer_notes',
  'sans piment',
  'L1-B8 temoin: moins de 24 h, la note du convive reste visible');
select is(
  public.get_orders_for_tracking('ba5e0000-0000-4000-8000-00000000000a',
    array['ba5e0000-0000-4000-8000-00000000f003']::uuid[]) -> 0 -> 'order_items' -> 0 ->> 'customer_notes',
  null,
  'L1-B8: plus de 24 h, la note du convive est NULL (avant: allergie arachide)');
select is(
  public.get_orders_for_tracking('ba5e0000-0000-4000-8000-00000000000a',
    array['ba5e0000-0000-4000-8000-00000000f003']::uuid[]) -> 0 -> 'order_items' -> 0 ->> 'item_name',
  'Poulet',
  'L1-B8 temoin: plus de 24 h, le libelle de l article reste visible (seule la note est coupee)');
reset role;

-- ===========================================================================
-- L1-B2 : droits par defaut fermes, et garde "RLS partout"
-- ===========================================================================
select is(
  (select count(*)::int from pg_default_acl d
     join pg_namespace n on n.oid = d.defaclnamespace
    where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole
      and exists (select 1 from aclexplode(d.defaclacl) a
                   where a.grantee in ('anon'::regrole, 'authenticated'::regrole))),
  0,
  'L1-B2: plus aucun droit par defaut de postgres vers anon/authenticated dans public (avant: 3)');
select ok(
  case when pg_has_role(current_user, 'supabase_admin', 'MEMBER') then
    not exists (select 1 from pg_default_acl d
                  join pg_namespace n on n.oid = d.defaclnamespace,
                       aclexplode(d.defaclacl) a
                 where n.nspname = 'public' and d.defaclrole = 'supabase_admin'::regrole
                   and a.grantee in ('anon'::regrole, 'authenticated'::regrole))
  else true end,
  'L1-B2: idem pour supabase_admin la ou la migration peut le modifier');

create table public.zz_base_sonde (id int);
create function public.zz_base_sonde_f() returns int language sql as $$ select 1 $$;
select ok(not has_table_privilege('authenticated', 'public.zz_base_sonde', 'SELECT'),
  'L1-B2: une table nouvelle n est plus ouverte a authenticated (avant: arwd)');
select ok(not has_function_privilege('authenticated', 'public.zz_base_sonde_f()', 'EXECUTE'),
  'L1-B2: une fonction nouvelle n est plus executable par authenticated (avant: X)');

-- Temoin positif de la sonde : avec un droit par defaut, elle le voit.
alter default privileges for role postgres in schema public grant select on tables to authenticated;
create table public.zz_base_sonde_ouverte (id int);
select ok(has_table_privilege('authenticated', 'public.zz_base_sonde_ouverte', 'SELECT'),
  'L1-B2 temoin: la sonde detecte un droit par defaut quand il existe');
alter default privileges for role postgres in schema public revoke select on tables from authenticated;

-- Garde CI : toute table de public a la RLS active. Temoin positif : la
-- requete voit les sondes (sans RLS), puis plus rien une fois retirees.
select ok(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
      and c.relname like 'zz_base_sonde%') = 2,
  'Garde RLS temoin: une table sans RLS est detectee');
drop table public.zz_base_sonde, public.zz_base_sonde_ouverte;
drop function public.zz_base_sonde_f();
select is(
  array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
         order by 1),
  '{}'::text[],
  'Garde RLS: toutes les tables de public ont la RLS active');

-- ===========================================================================
-- Espace logos : bornes figees. Schema storage minimal si absent (CI), puis
-- la migration est rejouee : le test prouve aussi qu'elle est idempotente.
-- ===========================================================================
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets (id, name, public) values ('logos', 'logos', true)
on conflict (id) do update set file_size_limit = null, allowed_mime_types = null;

\ir ../../migrations/20261214120000_securite_lot_base.sql

select is(
  (select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'logos'),
  row(true, 5242880::bigint, array['image/jpeg', 'image/png', 'image/webp'])::text,
  'logos: 5 Mo, jpeg/png/webp, public (valeurs de la production)');
select ok(
  (select convalidated from pg_constraint
    where conrelid = 'public.payments'::regclass and conname = 'payments_method_check'),
  'Idempotence: la migration rejouee garde la contrainte validee');
select is(
  (select count(*)::int from pg_trigger
    where tgrelid = 'public.recipes'::regclass and tgname = 'trg_recette_meme_restaurant'),
  1, 'Idempotence: un seul declencheur de recette apres rejeu');

select * from finish();
rollback;

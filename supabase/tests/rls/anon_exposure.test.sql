-- LOT 1 - surface reellement accessible au role anon.
--
-- Ces assertions sont la traduction en test des fuites verifiees en production le
-- 2026-07-31 (constats DB-01, DB-02, DB-06, DB-07, DB-12). Elles doivent echouer
-- si quelqu'un rouvre un grant ou recree une policy trop large.
--
-- Execution: psql "$LOCAL_DB" -f supabase/tests/rls/anon_exposure.test.sql

begin;
-- pgTAP est installe dans le schema `extensions`, PAS dans `public`: ses propres
-- tables recevraient sinon les privileges par defaut du schema public et
-- fausseraient l assertion "plus aucun privilege d ecriture pour anon".
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(41);

-- ---------------------------------------------------------------- DB-02 tenants
-- Les colonnes commerciales et de facturation ne doivent plus etre lisibles.
set local role anon;

select throws_ok(
  'select stripe_customer_id from public.tenants limit 1',
  '42501',
  null,
  'DB-02: anon ne peut pas lire tenants.stripe_customer_id'
);
select throws_ok(
  'select stripe_subscription_id from public.tenants limit 1',
  '42501', null,
  'DB-02: anon ne peut pas lire tenants.stripe_subscription_id'
);
select throws_ok(
  'select subscription_status from public.tenants limit 1',
  '42501', null,
  'DB-02: anon ne peut pas lire tenants.subscription_status'
);
select throws_ok(
  'select phone from public.tenants limit 1',
  '42501', null,
  'DB-02: anon ne peut pas lire tenants.phone'
);
select throws_ok(
  'select address from public.tenants limit 1',
  '42501', null,
  'DB-02: anon ne peut pas lire tenants.address'
);
select throws_ok(
  'select activation_events from public.tenants limit 1',
  '42501', null,
  'DB-02: anon ne peut pas lire tenants.activation_events'
);

-- Non-regression vitrine: ce que le storefront et le manifeste PWA lisent
-- reellement doit continuer de passer.
select lives_ok(
  'select slug, name from public.tenants limit 1',
  'DB-02 non-regression: anon lit toujours tenants.slug et tenants.name'
);
select lives_ok(
  'select name, logo_url, primary_color from public.tenants where deleted_at is null limit 1',
  'DB-02 non-regression: le manifeste PWA (name, logo_url, primary_color, filtre deleted_at) passe'
);
select lives_ok(
  'select id, primary_color, currency, opening_hours, custom_domain from public.tenants limit 1',
  'DB-02 non-regression: les colonnes vitrine restent lisibles'
);

-- ---------------------------------------------------------------- DB-06 coupons
select throws_ok(
  'select code from public.coupons limit 1',
  '42501', null,
  'DB-06: anon ne peut plus enumerer les codes promo'
);

-- ------------------------------------------------------- DB-01 push_subscriptions
select throws_ok(
  'select endpoint, p256dh, auth from public.push_subscriptions limit 1',
  '42501', null,
  'DB-01: anon ne peut pas lire les credentials Web Push'
);

-- -------------------------------------------------------------------- DB-07 ads
select throws_ok(
  'select id from public.ads limit 1',
  '42501', null,
  'DB-07: anon ne peut pas lire ads'
);

-- ------------------------------------------------------------------- DB-12 ecriture
select throws_ok(
  'insert into public.categories (id) values (gen_random_uuid())',
  '42501', null,
  'DB-12: anon ne peut pas inserer dans categories'
);
select throws_ok(
  'delete from public.admin_users',
  '42501', null,
  'DB-12: anon ne peut pas supprimer dans admin_users'
);

reset role;

-- Assertions structurelles, hors role.
-- Plus AUCUNE exception depuis 20261124110800 (audit B108): l'action serveur
-- d'inscription a la newsletter a ete supprimee (PR #385), et l'INSERT anonyme
-- direct contournait la limite de debit. Toute ecriture accordee a anon doit
-- faire echouer ce test.
select is(
  (select count(*)::int
   from information_schema.role_table_grants
   where grantee = 'anon' and table_schema = 'public'
     and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')),
  0,
  'DB-12: aucun privilege d ecriture pour anon, newsletter comprise'
);

select ok(
  not exists (
    select 1 from pg_policy
    where polrelid = 'public.newsletter_subscriber'::regclass and polcmd = 'a'
  ),
  'B108: plus aucune politique d insertion sur newsletter_subscriber'
);

select is(
  (select count(*)::int
   from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tenants'),
  0,
  'DB-02: public.tenants n est plus dans la publication supabase_realtime (le realtime ignore les grants colonne)'
);

select is(
  (select count(*)::int
   from pg_policies
   where tablename = 'push_subscriptions' and qual = 'true'),
  0,
  'DB-01: plus aucune policy USING (true) sur push_subscriptions'
);

-- ---------------------------------------------------------- LOT 2 des roles (L2-A)
-- Chaque fonction et vue creee par L2-A (conception-lot2 C.1, C.3, C.4, C.5,
-- C.12, F.1) : anon n'a AUCUN droit. Les privileges par defaut du schema
-- redonnent EXECUTE a anon a la creation d'une fonction : seul un REVOKE
-- explicite l'empeche, et c'est ce que ces lignes mesurent.
create temp table lot2_fonctions (signature text) on commit drop;
insert into lot2_fonctions values
  ('private.tenants_lecture_argent()'), ('private.tenants_caisse()'), ('private.tenants_salle()'),
  ('private.mes_lignes_membre()'), ('private.mes_tables_servies()'), ('private.journees_caisse()'),
  ('private.journee_caisse_min()'), ('private.montants_visibles(uuid)'), ('private.sans_prix(jsonb)'),
  ('private.valider_fuseau_restaurant()'), ('public.get_service_day_start(uuid)'),
  ('public.get_my_sales(uuid, timestamp with time zone, timestamp with time zone)'),
  ('public.assert_tenant_reports_menu(uuid)'), ('public.assert_tenant_business_reports_menu(uuid)'),
  ('public.marquer_geste_caisse()'), ('public.diffuser_commande_cuisine()');

select is((select count(*)::int from lot2_fonctions f where to_regprocedure(f.signature) is not null), 16,
  'L2-A temoin: les 16 fonctions existent (aucune signature fausse)');
select is(has_function_privilege('anon', f.signature, 'EXECUTE'), false,
          'L2-A: anon n execute PAS ' || f.signature)
  from lot2_fonctions f order by f.signature;
select is(has_function_privilege('authenticated', 'public.get_my_sales(uuid, timestamp with time zone, timestamp with time zone)', 'EXECUTE'), true,
  'L2-A temoin: la mesure sait repondre oui (authenticated execute get_my_sales)');

select is(has_table_privilege('anon', v, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          or has_any_column_privilege('anon', v, 'SELECT,INSERT,UPDATE,REFERENCES'), false,
          'L2-A: anon n a aucun droit sur la vue ' || v)
  from unnest(array['public.kitchen_orders', 'public.kitchen_order_items']) v order by v;
select is(has_table_privilege('authenticated', 'public.kitchen_orders', 'SELECT'), true,
  'L2-A temoin: authenticated lit la vue kitchen_orders');

set local role anon;
select throws_ok('select id from public.kitchen_orders limit 1', '42501', null,
  'L2-A: anon ne lit pas la vue kitchen_orders');
select throws_ok('select public.get_service_day_start(gen_random_uuid())', '42501', null,
  'L2-A: anon n appelle pas get_service_day_start');
reset role;

select * from finish();
rollback;

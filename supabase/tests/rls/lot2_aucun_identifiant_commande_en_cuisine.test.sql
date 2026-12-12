-- Aucun identifiant reel de commande (orders.id) lisible sous un jeton de
-- cuisine, L2-B appliquee (conception-lot2, C1 generique, F.1).
--
-- POURQUOI CE TEST EXISTE. orders.id est la cle qui ouvre les montants au
-- convive (get_orders_for_tracking). Un poste de cuisine ne doit le lire NULLE
-- PART. Un test par table ne suffit pas : une colonne ajoutee demain, une vue,
-- une fonction ou une cle composee ('<id>@<date>', N1) le ferait reapparaitre
-- sans que personne ne le voie. Ce test parcourt donc le CATALOGUE au moment
-- ou il tourne :
--   - chaque table et vue de `public` dont `authenticated` peut lire au moins
--     une colonne, et chaque colonne uuid, uuid[], text, varchar, jsonb (plus
--     json et text[], par prudence) : aucune valeur qui CONTIENT, en texte, un
--     orders.id (recherche par sous-chaine) ;
--   - chaque fonction de `public` executable par `authenticated` (hors
--     fonctions de declencheur) : son resultat, mis en texte, ne contient aucun
--     orders.id. Les arguments viennent de la table de cas lot2_cas ; une
--     fonction appelable sans cas fait echouer le test, sauf si son appel
--     (arguments nuls) leve 42501.
-- Chaque appel de fonction est annule (exception sentinelle ZZ998) : les
-- fonctions d'ecriture ne laissent aucun effet sur la suite du test.
--
-- TEMOINS. La meme recherche sous le jeton du caissier TROUVE des orders.id ;
-- une vue et une fonction fuyantes creees ici sont detectees, une fonction
-- ajoutee sans cas fait echouer le parcours ; une ligne de reminders avec une cle
-- '<orders.id>@...' adressee au cuisinier est detectee (temoin de la
-- contenance). Puis des controles directs : order_notes, reference_id du stock,
-- get_stock_movements_page, reminders.subject_key, get_orders_for_tracking.
--
-- Execution: scripts/run-pgtap.sh, ou psql "$LOCAL_DB" -f ce fichier depuis la
-- racine du depot.

begin;
create extension if not exists pgtap with schema extensions;
-- Fixture : les fonctions d'aide de ce test (pg_temp, storage, migrations
-- rejouees) sont creees par postgres, qui ne donne plus EXECUTE a PUBLIC par
-- defaut depuis 20261212090000 (etat de la production). Rendu le temps de la
-- transaction seulement (rollback final).
alter default privileges for role postgres grant execute on functions to public;
set local search_path = public, extensions;
\ir ../lot2_jeu_commun.sql

select plan(18);

-- ---------------------------------------------------------------------------
-- Tables de travail, lisibles par `authenticated` (le parcours tourne sous ce role)
-- ---------------------------------------------------------------------------
create temp table lot2_ids_cmd as
select o.id::text as id from public.orders o
 where o.tenant_id in ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-00000000000b');
create temp table lot2_fuites (passe text, objet text, colonne text, detail text);
create temp table lot2_appels (passe text, fonction text, code text);
create temp table lot2_erreurs (passe text, objet text, colonne text, code text, message text);
create temp table lot2_cas (fonction text primary key, args text not null);
grant select on lot2_ids_cmd, lot2_cas to authenticated;
grant select, insert on lot2_fuites, lot2_appels, lot2_erreurs to authenticated;

-- Arguments par fonction, du point de vue d'un poste de cuisine : le restaurant
-- A, une periode de 30 jours, et, la ou une fonction attend une commande, le
-- seul identifiant qu'il connait (un id de kitchen_orders).
insert into lot2_cas (fonction, args) values
  ('adjust_ingredient_stock_tx', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'c2000000-0000-4000-8000-000000000651'::uuid, 1::numeric, 'manual_add', 'lot2', null::uuid, null::uuid, null::numeric$c$),
  ('assert_tenant_business_reports_menu', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('assert_tenant_reports_menu', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('cancel_stock_count', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, gen_random_uuid()$c$),
  ('close_table_session_if_settled', $c$gen_random_uuid(), 'c2000000-0000-4000-8000-00000000000a'::uuid, now(), false$c$),
  ('commit_stock_count', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, gen_random_uuid(), null::uuid$c$),
  ('delete_my_account', $c$$c$),
  ('encaisser_commande', $c$(select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), 'c2000000-0000-4000-8000-00000000000a'::uuid, 'cash', 0::bigint$c$),
  ('facteurs_plateforme_conformes', $c$$c$),
  ('generate_menu_slug', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'Carte'$c$),
  ('get_category_breakdown', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_co_ordered_items', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, array['c2000000-0000-4000-8000-000000000611'::uuid], 5$c$),
  ('get_daily_revenue', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day', 'Africa/Douala'$c$),
  ('get_dish_margins', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_house_account_balances', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('get_losses_by_reason', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_my_inventory_tenant_ids', $c$$c$),
  ('get_my_sales', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_my_tenant_ids', $c$$c$),
  ('get_my_tenant_ids_array', $c$$c$),
  ('get_order_summary', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_orders_for_tracking', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, (select array_agg(k.id) from public.kitchen_orders k)$c$),
  ('get_payment_method_report', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_period_comparison', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'week', 'Africa/Douala'$c$),
  ('get_sales_heatmap', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day', 'Africa/Douala'$c$),
  ('get_server_performance', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_service_day_start', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('get_restaurant_day_start', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('get_staff_stock_report', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_stock_losses_report', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_stock_movements_page', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 200, 0$c$),
  ('get_stock_status', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('get_storefront_ads', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('get_tenant_by_slug', $c$'lot2-a'$c$),
  ('get_top_items', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day', 10$c$),
  ('get_venue_report', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day'$c$),
  ('get_venue_top_items', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, now() - interval '30 days', now() + interval '1 day', 5$c$),
  ('has_tenant_floor_permission', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('has_tenant_money_permission', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('has_tenant_write_permission', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'kitchen.track'$c$),
  ('import_recipes_tx', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, '[]'::jsonb, '[]'::jsonb$c$),
  ('increment_login_count', $c$(select au.id from public.admin_users au where au.user_id = auth.uid() limit 1)$c$),
  ('is_super_admin', $c$$c$),
  ('is_tenant_owner', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('mfa_satisfait', $c$$c$),
  ('annuler_commande', $c$(select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), 'c2000000-0000-4000-8000-00000000000a'::uuid, null::uuid$c$),
  ('offrir_commande', $c$(select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), 'c2000000-0000-4000-8000-00000000000a'::uuid, 'lot2', null::uuid$c$),
  ('demander_autorisation', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'cancel', 'c2000000-0000-4000-8000-000000000202'::uuid, '482913', (select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), null::uuid, null::bigint$c$),
  ('mon_code_defini', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('mon_restaurant_a_le_stock', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$),
  ('open_stock_count', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'lot2', null::uuid, null::uuid[]$c$),
  ('reassign_order_table', $c$(select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), 'c2000000-0000-4000-8000-00000000000a'::uuid, 'T1'$c$),
  ('reconcile_stock_ledger', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, null::uuid$c$),
  ('record_loss_tx', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'c2000000-0000-4000-8000-000000000651'::uuid, 1::numeric, 'other', 'lot2', null::uuid$c$),
  ('record_refund', $c$(select k.id from public.kitchen_orders k order by k.created_at, k.id limit 1), 'c2000000-0000-4000-8000-00000000000a'::uuid, 100::numeric, 'cash', null::uuid, gen_random_uuid()$c$),
  ('regenerate_auto_suggestions', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, '[]'::jsonb$c$),
  ('reorder_categories', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, '[]'::jsonb$c$),
  ('reorder_menus', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, '{}'::uuid[]$c$),
  ('request_account_deletion', $c$$c$),
  ('reserver_alerte_nouvelle_connexion', $c$$c$),
  ('save_stock_count_lines', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, gen_random_uuid(), '[]'::jsonb$c$),
  ('set_opening_stock', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'c2000000-0000-4000-8000-000000000651'::uuid, 5::numeric, null::uuid$c$),
  ('set_recipe_tx', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'c2000000-0000-4000-8000-000000000611'::uuid, '[]'::jsonb$c$),
  ('tenant_permission_level', $c$'c2000000-0000-4000-8000-00000000000a'::uuid, 'kitchen.track'$c$),
  ('tenants_avec_droit', $c$'kitchen.track', 'full'$c$),
  ('verify_stock_ledger', $c$'c2000000-0000-4000-8000-00000000000a'::uuid$c$);

-- ---------------------------------------------------------------------------
-- Le parcours. SECURITY INVOKER : il tourne avec les droits de l'appelant.
-- ---------------------------------------------------------------------------
create function pg_temp.lot2_parcours(p_passe text) returns void
language plpgsql as $parcours$
declare
  r record;
  v_n bigint;
  v_res text;
  v_cas text;
  v_code text;
begin
  -- 1. Tables et vues, colonne par colonne, selon le catalogue du moment.
  for r in
    select c.relname, a.attname
      from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'v', 'm', 'p', 'f')
       and a.atttypid in ('uuid'::regtype, 'uuid[]'::regtype, 'text'::regtype, 'varchar'::regtype,
                          'jsonb'::regtype, 'json'::regtype, 'text[]'::regtype)
       and has_column_privilege(c.oid, a.attnum, 'SELECT')
     order by 1, 2
  loop
    begin
      execute format(
        'select count(*) from public.%I t where exists (select 1 from pg_temp.lot2_ids_cmd i where strpos(t.%I::text, i.id) > 0)',
        r.relname, r.attname) into v_n;
      if v_n > 0 then
        insert into pg_temp.lot2_fuites values (p_passe, r.relname, r.attname, v_n || ' ligne(s)');
      end if;
    exception when others then
      insert into pg_temp.lot2_erreurs values (p_passe, r.relname, r.attname, sqlstate, sqlerrm);
    end;
  end loop;

  -- 2. Fonctions executables, hors declencheurs.
  for r in
    select p.proname,
           (select string_agg('null::' || format_type(t, null), ', ' order by o)
              from unnest(p.proargtypes::oid[]) with ordinality as u(t, o)) as nuls,
           count(*) over (partition by p.proname) as surcharges
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind = 'f'
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and has_function_privilege(p.oid, 'EXECUTE')
     order by 1
  loop
    v_cas := null;
    select c.args into v_cas from pg_temp.lot2_cas c where c.fonction = r.proname;
    if r.surcharges > 1 then
      insert into pg_temp.lot2_fuites values (p_passe, r.proname, null, 'fonction surchargee : un cas par signature est requis');
      continue;
    end if;
    v_res := null;
    begin
      execute format('select coalesce(string_agg(x::text, %L), %L) from public.%I(%s) as x',
                     ' | ', '', r.proname, coalesce(v_cas, r.nuls, '')) into v_res;
      -- Sentinelle : annule tout effet de l'appel, garde le resultat.
      raise exception 'annulation' using errcode = 'ZZ998';
    exception
      when sqlstate 'ZZ998' then v_code := 'ok';
      when others then v_code := sqlstate;
    end;
    insert into pg_temp.lot2_appels values (p_passe, r.proname, v_code);
    if v_cas is null and v_code is distinct from '42501' then
      insert into pg_temp.lot2_fuites values (p_passe, r.proname, null, 'fonction appelable sans cas (' || v_code || ')');
    end if;
    if v_res is not null and exists (select 1 from pg_temp.lot2_ids_cmd i where strpos(v_res, i.id) > 0) then
      insert into pg_temp.lot2_fuites values (p_passe, r.proname, 'resultat', left(v_res, 200));
    end if;
  end loop;
end;
$parcours$;

set local role authenticated;

-- ===========================================================================
-- 1. Cuisinier puis chef : rien
-- ===========================================================================
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select pg_temp.lot2_parcours('cuisinier');
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000103"}';
select pg_temp.lot2_parcours('chef');

select is((select count(*) from lot2_fuites where passe = 'cuisinier'), 0::bigint,
  'cuisinier : aucune table, vue ni fonction de public ne rend un orders.id');
select diag(passe || ' ' || objet || '.' || coalesce(colonne, '') || ' : ' || detail)
  from lot2_fuites where passe in ('cuisinier', 'chef');
select is((select count(*) from lot2_fuites where passe = 'chef'), 0::bigint,
  'chef : aucune table, vue ni fonction de public ne rend un orders.id');

-- Le parcours a bien tout couvert : une colonne et une fonction par objet du catalogue.
select is((select count(*) from lot2_appels where passe = 'cuisinier'),
          (select count(*) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
              and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
              and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  'parcours : chaque fonction executable par authenticated a ete appelee sous le jeton du cuisinier');
select ok((select count(*) from lot2_appels where passe = 'cuisinier' and code = 'ok') >= 20,
  'parcours : au moins 20 fonctions ont rendu un resultat au cuisinier (le parcours n''est pas vide)');
select diag('cuisinier, appel refuse 42501 : ' || string_agg(fonction, ', ' order by fonction))
  from lot2_appels where passe = 'cuisinier' and code = '42501';
select diag('erreur de lecture : ' || passe || ' ' || objet || '.' || colonne || ' ' || code || ' ' || message)
  from lot2_erreurs;
select is((select count(*) from lot2_erreurs where passe in ('cuisinier', 'chef')), 0::bigint,
  'parcours : aucune lecture de table ou de vue n''a echoue (chaque colonne a vraiment ete fouillee)');

-- ===========================================================================
-- 2. Temoins : la recherche sait trouver
-- ===========================================================================
-- 2a. Le caissier lit les commandes du jour : la meme recherche les trouve.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select pg_temp.lot2_parcours('caissier');
select is((select count(*) from lot2_fuites where passe = 'caissier' and objet = 'orders' and colonne = 'id'), 1::bigint,
  'temoin : sous le jeton du caissier, la recherche TROUVE des orders.id dans orders.id');

-- 2b. Une vue et une fonction fuyantes, creees par le superutilisateur (donc
-- sans RLS), sont detectees ; une fonction ajoutee sans cas fait echouer.
reset role;
create view public.lot2_vue_fuyante as select o.order_number, o.id::text as reference from public.orders o;
grant select on public.lot2_vue_fuyante to authenticated;
create function public.lot2_fonction_fuyante() returns setof uuid
language sql stable security definer set search_path = '' as $f$ select o.id from public.orders o $f$;
create function public.lot2_fonction_sans_cas(p uuid) returns integer
language sql stable as $f$ select 1 $f$;
grant execute on function public.lot2_fonction_fuyante(), public.lot2_fonction_sans_cas(uuid) to authenticated;
insert into lot2_cas values ('lot2_fonction_fuyante', '');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select pg_temp.lot2_parcours('temoin_vue');
select is((select count(*) from lot2_fuites where passe = 'temoin_vue' and objet = 'lot2_vue_fuyante' and colonne = 'reference'), 1::bigint,
  'temoin : une vue qui expose orders.id en texte est detectee sous le jeton du cuisinier');
select is((select count(*) from lot2_fuites where passe = 'temoin_vue' and objet = 'lot2_fonction_fuyante' and colonne = 'resultat'), 1::bigint,
  'temoin : une fonction qui rend des orders.id est detectee dans son resultat');
select is((select count(*) from lot2_fuites where passe = 'temoin_vue' and objet = 'lot2_fonction_sans_cas' and detail like 'fonction appelable sans cas%'), 1::bigint,
  'temoin : une fonction executable ajoutee sans cas fait echouer le parcours');
reset role;
drop view public.lot2_vue_fuyante;
drop function public.lot2_fonction_fuyante(), public.lot2_fonction_sans_cas(uuid);
delete from lot2_cas where fonction = 'lot2_fonction_fuyante';

-- 2c. Contenance : une cle '<orders.id>@<date>' adressee au cuisinier est detectee.
insert into public.reminders (tenant_id, rule, subject_key, recipient_id)
values ('c2000000-0000-4000-8000-00000000000a', 'order_ready_not_served',
        'c2000000-0000-4000-8000-000000000301@2026-11-28T10:00:00Z', 'c2000000-0000-4000-8000-000000000204');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';
select pg_temp.lot2_parcours('temoin_rappel');
select is((select count(*) from lot2_fuites where passe = 'temoin_rappel' and objet = 'reminders' and colonne = 'subject_key'), 1::bigint,
  'temoin : une cle de rappel <orders.id>@<date> adressee au cuisinier est detectee (recherche par contenance)');
reset role;
delete from public.reminders where tenant_id = 'c2000000-0000-4000-8000-00000000000a';

-- ===========================================================================
-- 3. Controles directs
-- ===========================================================================
create temp table lot2_cuisine01 as
select kitchen_id from public.orders where id = 'c2000000-0000-4000-8000-000000000301';
grant select on lot2_cuisine01 to authenticated;
-- Un rappel deja repris (cle sur kitchen_id), adresse au cuisinier.
insert into public.reminders (tenant_id, rule, subject_key, recipient_id)
select 'c2000000-0000-4000-8000-00000000000a', 'order_ready_not_served',
       kitchen_id::text || '@2026-11-28T10:00:00Z', 'c2000000-0000-4000-8000-000000000204'
  from lot2_cuisine01;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000104"}';

select is((select count(*) from public.order_notes), 0::bigint,
  'order_notes : le cuisinier ne lit aucune note (elle herite de la lecture de orders)');
select is((select count(*) from public.stock_movements sm
            where sm.reference_id = (select kitchen_id from lot2_cuisine01)), 1::bigint,
  'stock_movements : le cuisinier lit la sortie de stock de la commande 01, par son kitchen_id');
select is((select count(*) from public.get_stock_movements_page('c2000000-0000-4000-8000-00000000000a', 200, 0) g
            where g.reference_id = (select kitchen_id from lot2_cuisine01) and g.order_number = 'L2-1'), 1::bigint,
  'get_stock_movements_page : reference_id = kitchen_id et numero de commande rendu, pour le cuisinier');
select is((select count(*) from public.reminders r
            where r.subject_key like (select kitchen_id::text from lot2_cuisine01) || '@%'
              and not exists (select 1 from lot2_ids_cmd i where strpos(r.subject_key, i.id) > 0)), 1::bigint,
  'reminders.subject_key : le cuisinier lit son rappel, cle sur kitchen_id, sans orders.id');
select is((select count(*) from public.kitchen_orders), 4::bigint,
  'kitchen_orders : le cuisinier voit les 4 commandes actives de A (base des controles qui suivent)');
select is((select count(*) from public.kitchen_orders k
            where public.get_orders_for_tracking('c2000000-0000-4000-8000-00000000000a', array[k.id]) <> '[]'::jsonb), 0::bigint,
  'get_orders_for_tracking : appele avec chaque kitchen_orders.id, rend [] (le kitchen_id n''ouvre rien)');

-- Temoins des controles directs : le caissier lit la note du jour ; un vrai
-- orders.id ouvre bien le suivi.
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000106"}';
select is((select count(*) from public.order_notes where note = 'sans piment'), 1::bigint,
  'temoin order_notes : le caissier lit la note de la commande du jour');
select is(jsonb_array_length(public.get_orders_for_tracking('c2000000-0000-4000-8000-00000000000a',
            array['c2000000-0000-4000-8000-000000000301'::uuid])), 1,
  'temoin get_orders_for_tracking : un vrai orders.id rend bien la commande');

select * from finish();
rollback;

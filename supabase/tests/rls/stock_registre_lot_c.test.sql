-- Programme STOCK, lot C (migration 20261213130000_stock_registre_lot_c).
--
-- D7 : le controle "cette commande est-elle deja deduite ?" (destock_order,
--      restock_order) lit le registre par reference : il doit passer par un
--      index, pas par un parcours de tout le registre de tous les restaurants.
-- D8 : l'historique de stock est conserve. Supprimer un produit qui a des
--      mouvements est refuse (cle etrangere), un produit se desactive.
-- N2 : personne ne modifie ni ne supprime un mouvement, pas meme le role
--      serveur (service_role) ni le proprietaire de la base, sauf par la voie
--      explicite et tracee (reset_tenant_data, effacement d'un restaurant).
-- N3 : anon ne lit plus le registre (aucun usage public).
--
-- Chaque refus a son temoin positif. Sans la migration, les assertions de
-- refus, d'index et de trace echouent (verifie avant correctif, voir la PR).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(55);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('f9000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'gerant-lotc@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('f9000000-0000-4000-8000-00000000000a', 'lotc-a', 'Lot C A', true, 'business', 'active'),
       ('f9000000-0000-4000-8000-00000000000b', 'lotc-b', 'Lot C B', true, 'business', 'active'),
       ('f9000000-0000-4000-8000-00000000000c', 'lotc-c', 'Lot C C', true, 'business', 'active'),
       ('f9000000-0000-4000-8000-00000000000e', 'lotc-e', 'Lot C E', true, 'business', 'active'),
       ('f9000000-0000-4000-8000-00000000000f', 'lotc-f', 'Lot C F', true, 'business', 'active');

insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('f9000000-0000-4000-8000-00000000000a', 'f9000000-0000-4000-8000-0000000000a1',
        'gerant-lotc@test.local', array['manager'], true);

-- 101 a un historique, 102 n'en a aucun, 103 sert au fournisseur. 201 est a B, 301 a C.
insert into public.ingredients (id, tenant_id, name, unit, current_stock) values
  ('f9100000-0000-4000-8000-000000000101', 'f9000000-0000-4000-8000-00000000000a', 'Riz', 'kg', 0),
  ('f9100000-0000-4000-8000-000000000102', 'f9000000-0000-4000-8000-00000000000a', 'Neuf', 'kg', 0),
  ('f9100000-0000-4000-8000-000000000103', 'f9000000-0000-4000-8000-00000000000a', 'Huile', 'L', 0),
  ('f9100000-0000-4000-8000-000000000201', 'f9000000-0000-4000-8000-00000000000b', 'Riz B', 'kg', 0),
  ('f9100000-0000-4000-8000-000000000301', 'f9000000-0000-4000-8000-00000000000c', 'Riz C', 'kg', 0);
insert into public.suppliers (id, tenant_id, name) values
  ('f9500000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-00000000000a', 'Grossiste lot C');

set local request.jwt.claims = '{"role":"service_role"}';
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000a',
  'f9100000-0000-4000-8000-000000000101', 10, 'manual_add');
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000a',
  'f9100000-0000-4000-8000-000000000103', 5, 'manual_add', null, null,
  'f9500000-0000-4000-8000-000000000001', 900);
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000b',
  'f9100000-0000-4000-8000-000000000201', 7, 'manual_add');
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000c',
  'f9100000-0000-4000-8000-000000000301', 4, 'manual_add');
reset request.jwt.claims;

-- ===========================================================================
-- D7 : index sur le controle anti-doublon
-- ===========================================================================
create function pg_temp.plan_texte(p_sql text) returns text language plpgsql as $$
declare r text; acc text := '';
begin
  for r in execute 'explain ' || p_sql loop acc := acc || r || E'\n'; end loop;
  return acc;
end $$;
-- Restaurant D : un registre de 3000 lignes (1000 commandes) et des statistiques
-- a jour, pour que le choix du planificateur ait un sens : sur une table quasi
-- vide, il prend indifferemment n'importe quel index (resultat instable).
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('f9000000-0000-4000-8000-00000000000d', 'lotc-d', 'Lot C D', true, 'business', 'active');
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
values ('f9100000-0000-4000-8000-000000000401', 'f9000000-0000-4000-8000-00000000000d', 'Riz D', 'kg', 0);
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id)
select 'f9000000-0000-4000-8000-00000000000d', 'f9100000-0000-4000-8000-000000000401',
       (array['order_destock', 'order_restock', 'manual_add'])[1 + g % 3], 1,
       ('f9400000-0000-4000-8000-' || lpad((g / 3)::text, 12, '0'))::uuid
  from generate_series(0, 2999) g;
analyze public.stock_movements;
set local enable_seqscan = off;
select matches(
  -- Lot B (19/12): le controle filtre aussi le restaurant, comme destock_order.
  pg_temp.plan_texte($$select 1 from public.stock_movements
    where tenant_id = 'f9000000-0000-4000-8000-00000000000d'
      and reference_id = 'f9400000-0000-4000-8000-000000000001' and movement_type = 'order_destock'$$),
  'idx_stock_movements_reference',
  'D7: le controle anti-doublon de destock_order passe par idx_stock_movements_reference');
select matches(
  pg_temp.plan_texte($$select 1 from public.stock_movements r
    where r.reference_id = 'f9400000-0000-4000-8000-000000000001' and r.tenant_id = 'f9000000-0000-4000-8000-00000000000d'
      and r.movement_type = 'order_restock'$$),
  'idx_stock_movements_reference',
  'D7: le controle anti-doublon de restock_order passe par le meme index');
reset enable_seqscan;

-- ===========================================================================
-- D8 : un produit avec historique ne se supprime pas
-- ===========================================================================
select throws_ok(
  $$delete from public.ingredients where id = 'f9100000-0000-4000-8000-000000000101'$$,
  '23503', null, 'D8 proprietaire de la base: supprimer un produit qui a des mouvements est refuse');
select is((select count(*)::int from public.stock_movements
            where ingredient_id = 'f9100000-0000-4000-8000-000000000101'), 1,
  'D8: son mouvement est toujours la');
select lives_ok(
  $$delete from public.ingredients where id = 'f9100000-0000-4000-8000-000000000102'$$,
  'D8 temoin: un produit SANS mouvement (creation annulee) se supprime encore');
select lives_ok(
  $$update public.ingredients set is_active = false where id = 'f9100000-0000-4000-8000-000000000101'$$,
  'D8 temoin: un produit avec historique se desactive (suppression douce)');

set local role authenticated;
set local request.jwt.claims = '{"sub":"f9000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$delete from public.ingredients where id = 'f9100000-0000-4000-8000-000000000101'$$,
  '23503', null, 'D8 gerant (inventory.edit) par l''API: la suppression qui effacait l''historique est refusee');
reset role;
reset request.jwt.claims;

-- ===========================================================================
-- N2 : registre immuable pour tous les roles
-- ===========================================================================
select throws_ok(
  $$update public.stock_movements set quantity = 99 where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2 proprietaire de la base: modifier une quantite est refuse');
select throws_ok(
  $$update public.stock_movements set created_at = now() - interval '1 year'
     where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2: antidater un mouvement est refuse');
select throws_ok(
  $$delete from public.stock_movements where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2 proprietaire de la base: supprimer un mouvement sans autorisation est refuse');
select throws_ok(
  $$truncate public.stock_movements$$,
  '42501', null, 'N2: vider le registre est refuse');

select ok(not has_table_privilege('service_role', 'public.stock_movements', 'UPDATE'),
  'N2 service_role: plus de droit UPDATE sur le registre');
select ok(not has_table_privilege('service_role', 'public.stock_movements', 'DELETE'),
  'N2 service_role: plus de droit DELETE sur le registre');
select ok(not has_table_privilege('service_role', 'public.stock_movements', 'TRUNCATE'),
  'N2 service_role: plus de droit TRUNCATE sur le registre');
select ok(has_table_privilege('service_role', 'public.stock_movements', 'INSERT')
          and has_table_privilege('service_role', 'public.stock_movements', 'SELECT'),
  'N2 temoin: service_role garde INSERT et SELECT (seeds, tests, lecture serveur)');

set local role service_role;
select throws_ok(
  $$update public.stock_movements set notes = 'pirate' where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2 service_role: UPDATE direct refuse');
select throws_ok(
  $$delete from public.stock_movements where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2 service_role: DELETE direct refuse');
select throws_ok(
  $$select public.autoriser_effacement_registre_stock(array['f9000000-0000-4000-8000-00000000000a']::uuid[], 'pirate')$$,
  '42501', null, 'N2 service_role: la voie d''effacement n''est pas appelable par l''API');
reset role;

select ok(not has_function_privilege('authenticated', 'public.autoriser_effacement_registre_stock(uuid[], text)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.autoriser_effacement_registre_stock(uuid[], text)', 'EXECUTE'),
  'N2: ni authenticated ni anon ne peuvent ouvrir la voie d''effacement');

-- Un fournisseur supprime : sa reference passe a NULL dans le registre (cle
-- ON DELETE SET NULL), seule modification toleree, le reste est intact.
select lives_ok(
  $$delete from public.suppliers where id = 'f9500000-0000-4000-8000-000000000001'$$,
  'N2 temoin: supprimer un fournisseur passe encore');
select is((select (supplier_id is null and quantity = 5 and unit_cost = 900)
             from public.stock_movements where ingredient_id = 'f9100000-0000-4000-8000-000000000103'),
  true, 'N2 temoin: le mouvement garde quantite et cout, seul le fournisseur est detache');
select throws_ok(
  $$update public.stock_movements set supplier_id = null, quantity = 1
     where ingredient_id = 'f9100000-0000-4000-8000-000000000101'$$,
  '42501', null, 'N2: profiter du passage a NULL pour changer autre chose est refuse');

-- ===========================================================================
-- N3 : anon ne lit pas le registre
-- ===========================================================================
select ok(not has_table_privilege('anon', 'public.stock_movements', 'SELECT'),
  'N3: anon n''a plus SELECT sur stock_movements');
select ok(has_table_privilege('authenticated', 'public.stock_movements', 'SELECT'),
  'N3 temoin: authenticated garde SELECT (filtre par la RLS)');

-- ===========================================================================
-- Voie explicite et tracee : reset_tenant_data('all')
-- ===========================================================================
select lives_ok(
  $$select public.reset_tenant_data('f9000000-0000-4000-8000-00000000000a', 'all')$$,
  'Voie: reset_tenant_data(all) efface encore le registre du restaurant');
select is((select count(*)::int from public.stock_movements
            where tenant_id = 'f9000000-0000-4000-8000-00000000000a' and movement_type <> 'opening'), 0,
  'Voie: plus aucun mouvement d''avant la remise a zero');
select is((select coalesce(sum(quantity), 0) from public.stock_movements
            where tenant_id = 'f9000000-0000-4000-8000-00000000000a'),
          (select sum(current_stock) from public.ingredients where tenant_id = 'f9000000-0000-4000-8000-00000000000a'),
  'Voie: le registre repart du stock actuel (lignes d''ouverture)');
select is((select count(*)::int from public.platform_audit_log
            where action = 'stock_ledger.erase_authorized' and tenant_id = 'f9000000-0000-4000-8000-00000000000a'
              and reason = 'reset_tenant_data(all)' and (metadata->>'mouvements')::int = 2), 1,
  'Voie: la remise a zero laisse une trace (2 mouvements effaces) dans platform_audit_log');
select is(coalesce(current_setting('attabl.effacement_registre_stock', true), ''), '',
  'Voie: l''autorisation est retiree des la fin de la remise a zero');
select throws_ok(
  $$delete from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000a'$$,
  '42501', null, 'Voie: apres la remise a zero, une suppression directe est de nouveau refusee');
-- Reposer le drapeau a la main apres la remise a zero (meme transaction, la
-- ligne d'audit de la remise existe encore) ne rouvre pas la voie.
select pg_catalog.set_config('attabl.effacement_registre_stock', 'f9000000-0000-4000-8000-00000000000a', true);
select throws_ok(
  $$delete from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000a'$$,
  '42501', null, 'Voie: le drapeau repose a la main apres la remise a zero ne permet pas un second effacement');
select pg_catalog.set_config('attabl.effacement_registre_stock', '', true);
select is((select count(*)::int from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000b'), 1,
  'Voie: le registre de l''autre restaurant est intact');

-- L'autorisation vaut pour les restaurants nommes, pas pour les autres.
select public.autoriser_effacement_registre_stock(array['f9000000-0000-4000-8000-00000000000b']::uuid[], 'test lot C');
select throws_ok(
  $$delete from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000c'$$,
  '42501', null, 'Voie: autoriser B ne permet pas d''effacer le registre de C');
select lives_ok(
  $$delete from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000b'$$,
  'Voie temoin: le registre de B, nomme et trace, s''efface');
select pg_catalog.set_config('attabl.effacement_registre_stock', '', true);

-- Le drapeau seul ne suffit pas : sans la ligne d'audit ecrite par la voie
-- tracee dans la meme transaction, l'effacement reste refuse.
select pg_catalog.set_config('attabl.effacement_registre_stock', 'f9000000-0000-4000-8000-00000000000d', true);
select throws_ok(
  $$delete from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000d'$$,
  '42501', null, 'Voie: poser le drapeau a la main, sans trace, ne permet pas d''effacer');
select pg_catalog.set_config('attabl.effacement_registre_stock', '', true);

select ok(not has_function_privilege('authenticated', 'public.registre_stock_mouvements_immuables()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.registre_stock_mouvements_immuables()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.registre_stock_mouvements_immuables()', 'EXECUTE'),
  'N2: la fonction de garde n''est executable ni par anon, ni par authenticated, ni par service_role');
select ok(not has_function_privilege('authenticated', 'public.tracer_effacement_registre_restaurant()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.tracer_effacement_registre_restaurant()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.tracer_effacement_registre_restaurant()', 'EXECUTE'),
  'N2: la fonction de trace n''est executable ni par anon, ni par authenticated, ni par service_role');

-- ===========================================================================
-- Cout d'achat a 4 decimales (controle PR #618) : 385 F/kg = 0,385 F/g
-- ===========================================================================
select col_type_is('public', 'ingredients', 'cost_per_unit', 'numeric(12,4)',
  'Cout: cost_per_unit garde 4 decimales, comme stock_movements.unit_cost');
insert into public.ingredients (id, tenant_id, name, unit, current_stock) values
  ('f9100000-0000-4000-8000-000000000202', 'f9000000-0000-4000-8000-00000000000b', 'Riz sac', 'g', 0),
  ('f9100000-0000-4000-8000-000000000203', 'f9000000-0000-4000-8000-00000000000b', 'Epice', 'g', 0);
set local request.jwt.claims = '{"role":"service_role"}';
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000b',
  'f9100000-0000-4000-8000-000000000202', 25000, 'manual_add', null, null, null, 0.385);
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000b',
  'f9100000-0000-4000-8000-000000000203', 1000, 'manual_add', null, null, null, 0.004);
select is((select cost_per_unit from public.ingredients where id = 'f9100000-0000-4000-8000-000000000202'),
  0.3850::numeric, 'Cout: un sac de 25 kg a 385 F/kg coute 0,385 F/g (pas 0,39)');
select is((select current_stock * cost_per_unit from public.ingredients where id = 'f9100000-0000-4000-8000-000000000202'),
  9625::numeric, 'Cout: la valeur du sac est 9 625 F (pas 9 750)');
select is((select cost_per_unit from public.ingredients where id = 'f9100000-0000-4000-8000-000000000203'),
  0.0040::numeric, 'Cout: une epice a 4 F/kg garde son cout (pas 0)');
select public.adjust_ingredient_stock_tx('f9000000-0000-4000-8000-00000000000b',
  'f9100000-0000-4000-8000-000000000202', 25000, 'manual_add', null, null, null, 0.4);
select is((select cost_per_unit from public.ingredients where id = 'f9100000-0000-4000-8000-000000000202'),
  0.3925::numeric, 'Cout: moyenne ponderee a 4 decimales ((0,385 + 0,4) / 2)');
reset request.jwt.claims;

-- ===========================================================================
-- Recettes : un produit utilise dans une recette ne se supprime pas
-- ===========================================================================
insert into public.categories (id, tenant_id, name)
values ('f9600000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-00000000000b', 'Plats');
insert into public.menu_items (id, tenant_id, category_id, name, price)
values ('f9700000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-00000000000b',
        'f9600000-0000-4000-8000-000000000001', 'Riz sauce', 2000);
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
values ('f9100000-0000-4000-8000-000000000204', 'f9000000-0000-4000-8000-00000000000b', 'Sel recette', 'g', 0);
insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
values ('f9000000-0000-4000-8000-00000000000b', 'f9700000-0000-4000-8000-000000000001',
        'f9100000-0000-4000-8000-000000000204', 5);
select throws_ok(
  $$delete from public.ingredients where id = 'f9100000-0000-4000-8000-000000000204'$$,
  '23503', null, 'Recettes: supprimer un produit utilise dans une recette est refuse (plus d''effacement silencieux)');
select is((select count(*)::int from public.recipes where ingredient_id = 'f9100000-0000-4000-8000-000000000204'), 1,
  'Recettes: la ligne de recette est toujours la');

-- ===========================================================================
-- Effacement d'un restaurant (scripts/effacer-tenants-test) : tout part avec lui
-- ===========================================================================
select lives_ok(
  $$delete from public.tenants where id = 'f9000000-0000-4000-8000-00000000000c'$$,
  'Effacement: supprimer un restaurant avec produits et mouvements passe (cascade)');
select is((select count(*)::int from public.stock_movements where tenant_id = 'f9000000-0000-4000-8000-00000000000c'), 0,
  'Effacement: son registre est parti avec lui');
select is((select count(*)::int from public.platform_audit_log
            where action = 'stock_ledger.erased_with_tenant' and target_type = 'tenant'
              and target_id = 'f9000000-0000-4000-8000-00000000000c'
              and (metadata->>'mouvements')::int = 1 and metadata->>'slug' = 'lotc-c'
              and metadata ? 'role'), 1,
  'Effacement: la suppression du restaurant laisse une trace (qui, quand, combien, quel restaurant)');

-- Restaurant B, avec produits, recette et registre : la voie tracee puis la
-- suppression. Une seule trace (celle de la voie), pas de doublon.
select public.autoriser_effacement_registre_stock(array['f9000000-0000-4000-8000-00000000000b']::uuid[], 'test lot C fin');
select lives_ok(
  $$delete from public.tenants where id = 'f9000000-0000-4000-8000-00000000000b'$$,
  'Effacement: un restaurant avec produits, recettes et registre se supprime (cles RESTRICT comprises)');
select is((select count(*)::int from public.platform_audit_log
            where target_id = 'f9000000-0000-4000-8000-00000000000b' and action = 'stock_ledger.erased_with_tenant'), 0,
  'Effacement: deja trace par la voie explicite, pas de seconde ligne');
select is((select count(*)::int from public.recipes where tenant_id = 'f9000000-0000-4000-8000-00000000000b'), 0,
  'Effacement: ses recettes sont parties avec lui');
select is((select count(*)::int from public.platform_audit_log
            where target_id = 'f9000000-0000-4000-8000-00000000000a' and action = 'stock_ledger.erased_with_tenant'), 0,
  'Effacement temoin: aucun restaurant vivant n''est trace comme efface');

-- E1 : le drapeau seul, pose a la main, ne dispense pas de la trace de la
-- suppression du restaurant (la voie exige aussi sa ligne d'audit).
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
values ('f9100000-0000-4000-8000-0000000002e1', 'f9000000-0000-4000-8000-00000000000e', 'Mil E', 'g', 0),
       ('f9100000-0000-4000-8000-0000000002f1', 'f9000000-0000-4000-8000-00000000000f', 'Mil F', 'g', 0);
insert into public.stock_movements (tenant_id, ingredient_id, movement_type, quantity)
values ('f9000000-0000-4000-8000-00000000000e', 'f9100000-0000-4000-8000-0000000002e1', 'opening', 5),
       ('f9000000-0000-4000-8000-00000000000f', 'f9100000-0000-4000-8000-0000000002f1', 'opening', 7);
select pg_catalog.set_config('attabl.effacement_registre_stock', 'f9000000-0000-4000-8000-00000000000e', true);
delete from public.tenants where id = 'f9000000-0000-4000-8000-00000000000e';
select pg_catalog.set_config('attabl.effacement_registre_stock', '', true);
select is((select count(*)::int from public.platform_audit_log
            where action = 'stock_ledger.erased_with_tenant'
              and target_id = 'f9000000-0000-4000-8000-00000000000e'
              and (metadata->>'mouvements')::int = 1), 1,
  'Effacement: le drapeau pose a la main ne supprime pas la trace de la suppression du restaurant');

-- Un jeton dont sub n'est pas un uuid ne bloque pas la suppression : l'auteur
-- est alors inconnu (NULL), la trace est ecrite.
set local request.jwt.claims = '{"role":"service_role","sub":"service_role"}';
select lives_ok(
  $$delete from public.tenants where id = 'f9000000-0000-4000-8000-00000000000f'$$,
  'Effacement: un sub de jeton qui n''est pas un uuid ne bloque pas la suppression du restaurant');
reset request.jwt.claims;
select is((select count(*)::int from public.platform_audit_log
            where action = 'stock_ledger.erased_with_tenant'
              and target_id = 'f9000000-0000-4000-8000-00000000000f' and actor_user_id is null), 1,
  'Effacement: avec un sub invalide, la trace est ecrite sans auteur');
select is((select count(*)::int from public.platform_audit_log
            where action = 'stock_ledger.erased_with_tenant'
              and target_id = 'f9000000-0000-4000-8000-00000000000a'), 0,
  'Effacement temoin: le restaurant A, vivant, n''a toujours aucune trace de suppression');

select * from finish();
rollback;

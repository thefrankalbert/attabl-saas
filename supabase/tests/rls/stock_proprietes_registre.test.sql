-- Programme STOCK, lot C : test de PROPRIETES du registre de stock.
--
-- 600 operations tirees au hasard (graine fixe, donc rejouable) sur 2
-- restaurants et 6 produits, par les VRAIES fonctions du registre :
-- reception, retrait, perte, vente (destock_order) avec rejeu, annulation
-- (restock_order) avec rejeu. A cote, un modele tenu a la main dit ce que
-- chaque operation doit produire. Puis on exige :
--   P1  stock final = 0 + entrees - sorties (le modele), produit par produit ;
--   P2  stock final = somme des mouvements (verify_stock_ledger vide) ;
--   P3  nombre de mouvements = nombre attendu : aucun perdu, aucun en double
--       (un rejeu de vente ou d'annulation n'ecrit rien) ;
--   P4  l'historique ne change jamais : l'empreinte des mouvements ecrits
--       avant chaque tranche de 100 operations est identique a la fin ;
--   P5  chaque tentative de modification ou de suppression d'un mouvement
--       tire au hasard (UPDATE quantite, UPDATE date, DELETE, en proprietaire
--       de la base) est refusee, et 0 n'a reussi ;
--   P6  aucun mouvement ne deborde sur l'autre restaurant.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('fa000000-0000-4000-8000-00000000000a', 'prop-a', 'Prop A', true, 'business', 'active'),
       ('fa000000-0000-4000-8000-00000000000b', 'prop-b', 'Prop B', true, 'business', 'active');
insert into public.ingredients (id, tenant_id, name, unit, current_stock)
select ('fa100000-0000-4000-8000-00000000000' || n)::uuid,
       case when n <= 3 then 'fa000000-0000-4000-8000-00000000000a' else 'fa000000-0000-4000-8000-00000000000b' end::uuid,
       'Produit ' || n, 'kg', 0
  from generate_series(1, 6) n;
insert into public.categories (id, tenant_id, name) values
  ('fa200000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000a', 'Plats'),
  ('fa200000-0000-4000-8000-00000000000b', 'fa000000-0000-4000-8000-00000000000b', 'Plats');
-- Deux plats par restaurant ; chaque plat consomme 2 produits de son restaurant.
insert into public.menu_items (id, tenant_id, category_id, name, price) values
  ('fa300000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'fa200000-0000-4000-8000-00000000000a', 'Plat A1', 1000),
  ('fa300000-0000-4000-8000-000000000002', 'fa000000-0000-4000-8000-00000000000a', 'fa200000-0000-4000-8000-00000000000a', 'Plat A2', 1000),
  ('fa300000-0000-4000-8000-000000000003', 'fa000000-0000-4000-8000-00000000000b', 'fa200000-0000-4000-8000-00000000000b', 'Plat B1', 1000),
  ('fa300000-0000-4000-8000-000000000004', 'fa000000-0000-4000-8000-00000000000b', 'fa200000-0000-4000-8000-00000000000b', 'Plat B2', 1000);
insert into public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed) values
  ('fa000000-0000-4000-8000-00000000000a', 'fa300000-0000-4000-8000-000000000001', 'fa100000-0000-4000-8000-000000000001', 0.250),
  ('fa000000-0000-4000-8000-00000000000a', 'fa300000-0000-4000-8000-000000000001', 'fa100000-0000-4000-8000-000000000002', 0.125),
  ('fa000000-0000-4000-8000-00000000000a', 'fa300000-0000-4000-8000-000000000002', 'fa100000-0000-4000-8000-000000000002', 0.300),
  ('fa000000-0000-4000-8000-00000000000a', 'fa300000-0000-4000-8000-000000000002', 'fa100000-0000-4000-8000-000000000003', 1.000),
  ('fa000000-0000-4000-8000-00000000000b', 'fa300000-0000-4000-8000-000000000003', 'fa100000-0000-4000-8000-000000000004', 0.075),
  ('fa000000-0000-4000-8000-00000000000b', 'fa300000-0000-4000-8000-000000000003', 'fa100000-0000-4000-8000-000000000005', 0.500),
  ('fa000000-0000-4000-8000-00000000000b', 'fa300000-0000-4000-8000-000000000004', 'fa100000-0000-4000-8000-000000000006', 2.000),
  ('fa000000-0000-4000-8000-00000000000b', 'fa300000-0000-4000-8000-000000000004', 'fa100000-0000-4000-8000-000000000004', 0.010);

-- Modele : delta et nombre de mouvements attendus par produit.
create temp table modele (ingredient_id uuid primary key, delta numeric(14,3) not null default 0, n int not null default 0);
insert into modele (ingredient_id) select id from public.ingredients where tenant_id in
  ('fa000000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000b');
create temp table commandes (order_id uuid, tenant_id uuid, menu_item_id uuid, qte int, annulee boolean default false);
create temp table empreintes (tranche int, ids uuid[], h text);
create temp table bilan (refus int, reussites_interdites int, rejeux_non_nuls int);

set local request.jwt.claims = '{"role":"service_role"}';

do $$
declare
  i int; op int; v_ing uuid; v_ten uuid; v_qty numeric(10,3); v_item uuid; v_q int;
  v_order uuid; v_n int; v_mv uuid; v_refus int := 0; v_ok_interdit int := 0; v_rejeu int := 0;
  r record;
begin
  perform setseed(0.4242);
  for i in 1 .. 600 loop
    -- Empreinte de l'historique tous les 100 ops (P4).
    if i % 100 = 1 then
      insert into empreintes
      select i, array_agg(id order by id),
             md5(string_agg(id::text || quantity::text || movement_type || coalesce(reference_id::text, '')
                            || created_at::text || coalesce(supplier_id::text, ''), '|' order by id))
        from public.stock_movements where tenant_id in
          ('fa000000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000b');
    end if;

    op := floor(random() * 6)::int;
    select id, tenant_id into v_ing, v_ten from public.ingredients
     where tenant_id in ('fa000000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000b')
     order by random() limit 1;
    v_qty := round((random() * 20 + 0.001)::numeric, 3);

    if op = 0 then
      perform public.adjust_ingredient_stock_tx(v_ten, v_ing, v_qty, 'manual_add');
      update modele set delta = delta + v_qty, n = n + 1 where ingredient_id = v_ing;
    elsif op = 1 then
      perform public.adjust_ingredient_stock_tx(v_ten, v_ing, -v_qty, 'manual_remove');
      update modele set delta = delta - v_qty, n = n + 1 where ingredient_id = v_ing;
    elsif op = 2 then
      perform public.record_loss_tx(v_ten, v_ing, v_qty, 'breakage');
      update modele set delta = delta - v_qty, n = n + 1 where ingredient_id = v_ing;
    elsif op = 3 then
      -- Vente : une ligne, puis rejeu (hors ligne) qui ne doit rien ecrire.
      select id into v_item from public.menu_items where tenant_id = v_ten order by random() limit 1;
      v_q := 1 + floor(random() * 4)::int;
      v_order := gen_random_uuid();
      insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status)
      values (v_order, v_ten, 'P-' || i, 1000 * v_q, 1000 * v_q, 'pending', 'pending');
      insert into public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name, tenant_id)
      values (v_order, v_item, v_q, 1000, 'Plat', v_ten);
      perform public.destock_order(v_order, v_ten);
      v_n := public.destock_order(v_order, v_ten);
      if v_n <> 0 then v_rejeu := v_rejeu + 1; end if;
      insert into commandes values (v_order, v_ten, v_item, v_q, false);
      for r in select ingredient_id, quantity_needed from public.recipes where menu_item_id = v_item loop
        update modele set delta = delta - r.quantity_needed * v_q, n = n + 1 where ingredient_id = r.ingredient_id;
      end loop;
    elsif op = 4 then
      -- Annulation d'une vente non encore annulee, puis rejeu.
      select * into r from commandes where not annulee order by random() limit 1;
      if found then
        perform public.restock_order(r.order_id, r.tenant_id);
        v_n := public.restock_order(r.order_id, r.tenant_id);
        if v_n <> 0 then v_rejeu := v_rejeu + 1; end if;
        update commandes set annulee = true where order_id = r.order_id;
        update modele m set delta = m.delta + rc.quantity_needed * r.qte, n = m.n + 1
          from public.recipes rc where rc.menu_item_id = r.menu_item_id and rc.ingredient_id = m.ingredient_id;
      end if;
    else
      -- Tentative interdite sur un mouvement existant (P5).
      select id into v_mv from public.stock_movements where tenant_id = v_ten order by random() limit 1;
      if found then
        begin
          case floor(random() * 3)::int
            when 0 then update public.stock_movements set quantity = quantity + 1 where id = v_mv;
            when 1 then update public.stock_movements set created_at = created_at - interval '1 day' where id = v_mv;
            else delete from public.stock_movements where id = v_mv;
          end case;
          v_ok_interdit := v_ok_interdit + 1;
        exception when insufficient_privilege then
          v_refus := v_refus + 1;
        end;
      end if;
    end if;
  end loop;
  insert into bilan values (v_refus, v_ok_interdit, v_rejeu);
end $$;

reset request.jwt.claims;

select is((select count(*)::int from modele m join public.ingredients i on i.id = m.ingredient_id
            where i.current_stock <> m.delta), 0,
  'P1: pour chaque produit, stock final = entrees - sorties du modele');
select is((select count(*)::int from public.ingredients i
            where i.tenant_id in ('fa000000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000b')
              and i.current_stock <> (select coalesce(sum(quantity), 0) from public.stock_movements sm where sm.ingredient_id = i.id)), 0,
  'P2: pour chaque produit, stock = somme des mouvements');
set local request.jwt.claims = '{"role":"service_role"}';
select is((select count(*)::int from public.verify_stock_ledger('fa000000-0000-4000-8000-00000000000a'))
        + (select count(*)::int from public.verify_stock_ledger('fa000000-0000-4000-8000-00000000000b')), 0,
  'P2: verify_stock_ledger ne trouve aucun ecart');
reset request.jwt.claims;
select is((select count(*)::int from modele m
            where m.n <> (select count(*) from public.stock_movements sm where sm.ingredient_id = m.ingredient_id)), 0,
  'P3: nombre de mouvements = nombre attendu, produit par produit (aucun perdu, aucun en double)');
select is((select rejeux_non_nuls from bilan), 0,
  'P3: aucun rejeu de vente ou d''annulation n''a ecrit de mouvement');
select is((select count(*)::int from empreintes e
            where e.h is distinct from (
              select md5(string_agg(id::text || quantity::text || movement_type || coalesce(reference_id::text, '')
                                    || created_at::text || coalesce(supplier_id::text, ''), '|' order by id))
                from public.stock_movements where id = any (e.ids))), 0,
  'P4: les mouvements de chaque tranche passee sont identiques a la fin (historique jamais modifie)');
select cmp_ok((select refus from bilan), '>', 50,
  'P5: plus de 50 tentatives de modification ou suppression ont ete faites, toutes refusees');
select is((select reussites_interdites from bilan), 0,
  'P5: aucune modification ni suppression de mouvement n''a reussi');
select is((select count(*)::int from public.stock_movements sm join public.ingredients i on i.id = sm.ingredient_id
            where sm.tenant_id <> i.tenant_id), 0,
  'P6: aucun mouvement ne porte un produit d''un autre restaurant');

select * from finish();
rollback;

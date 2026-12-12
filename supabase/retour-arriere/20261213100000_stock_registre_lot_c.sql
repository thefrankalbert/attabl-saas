-- Retour arriere de 20261213100000_stock_registre_lot_c.sql.
-- On retire l'index, les declencheurs, la voie d'effacement et sa trace, on
-- remet les cles ON DELETE CASCADE (registre et recettes), les privileges
-- d'avant et les corps d'origine de reset_tenant_data et de
-- adjust_ingredient_stock_tx (recopies de supabase/schema.sql, instantane
-- anterieur au lot C).
-- SEULE DONNEE TOUCHEE : ingredients.cost_per_unit repasse en numeric(10,2),
-- donc les couts sont arrondis au centime (0,385 -> 0,39), comme avant le lot C.
-- Les lignes ecrites dans platform_audit_log par la voie d'effacement
-- (actions 'stock_ledger.erase_authorized' et 'stock_ledger.erased_with_tenant')
-- restent : c'est un journal.
-- A appliquer en UNE transaction : psql --single-transaction -v ON_ERROR_STOP=1 -f <ce fichier>.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.reset_tenant_data(p_tenant_id uuid, p_reset_type text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  DECLARE
    orders_deleted int := 0;
    items_deleted int := 0;
    movements_deleted int := 0;
    coupons_reset int := 0;
  BEGIN
    IF p_tenant_id IS NULL THEN
      RAISE EXCEPTION 'p_tenant_id is required' USING ERRCODE = '22023';
    END IF;

    IF p_reset_type NOT IN ('orders', 'statistics', 'all') THEN
      RAISE EXCEPTION 'Invalid reset_type: %', p_reset_type USING ERRCODE = '22023';
    END IF;

    IF p_reset_type = 'orders' THEN
      WITH del_items AS (
        DELETE FROM order_items oi USING orders o
        WHERE oi.order_id = o.id AND o.tenant_id = p_tenant_id
        RETURNING 1
      ) SELECT count(*) INTO items_deleted FROM del_items;
      WITH del_orders AS (
        DELETE FROM orders WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO orders_deleted FROM del_orders;

    ELSIF p_reset_type = 'statistics' THEN
      WITH del_items AS (
        DELETE FROM order_items oi USING orders o
        WHERE oi.order_id = o.id AND o.tenant_id = p_tenant_id
          AND o.status IN ('delivered', 'cancelled')
        RETURNING 1
      ) SELECT count(*) INTO items_deleted FROM del_items;
      WITH del_orders AS (
        DELETE FROM orders WHERE tenant_id = p_tenant_id
          AND status IN ('delivered', 'cancelled') RETURNING 1
      ) SELECT count(*) INTO orders_deleted FROM del_orders;

    ELSIF p_reset_type = 'all' THEN
      WITH del_items AS (
        DELETE FROM order_items oi USING orders o
        WHERE oi.order_id = o.id AND o.tenant_id = p_tenant_id
        RETURNING 1
      ) SELECT count(*) INTO items_deleted FROM del_items;
      WITH del_orders AS (
        DELETE FROM orders WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO orders_deleted FROM del_orders;
      -- B76: la table s'appelle stock_movements (inventory_movements n'existe
      -- pas: le type 'all' echouait toujours).
      WITH del_mov AS (
        DELETE FROM stock_movements WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO movements_deleted FROM del_mov;
      -- Le registre repart du stock actuel, qui n'est pas efface: une ligne
      -- d'ouverture par ingredient a stock non nul, pour que registre et stock
      -- concordent (verify_stock_ledger). Seulement si le restaurant a le
      -- module Stock: sans lui, le verrou de plan refuse ces lignes, et un
      -- reconcile_stock_ledger les ecrira le jour ou il le reprend.
      IF public.tenant_effective_plan(p_tenant_id) IN ('pro', 'business', 'enterprise') THEN
        INSERT INTO stock_movements (tenant_id, ingredient_id, movement_type, quantity, notes)
        SELECT i.tenant_id, i.id, 'opening', i.current_stock, 'Remise a zero: stock de depart'
          FROM ingredients i
         WHERE i.tenant_id = p_tenant_id
           AND i.current_stock <> 0;
      END IF;
      WITH upd_coupons AS (
        UPDATE coupons SET current_uses = 0 WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO coupons_reset FROM upd_coupons;
    END IF;

    RETURN json_build_object(
      'reset_type', p_reset_type,
      'orders_deleted', orders_deleted,
      'items_deleted', items_deleted,
      'movements_deleted', movements_deleted,
      'coupons_reset', coupons_reset
    );
  END;
  $$;

CREATE OR REPLACE FUNCTION "public"."adjust_ingredient_stock_tx"("p_tenant_id" "uuid", "p_ingredient_id" "uuid", "p_delta" numeric, "p_movement_type" "text", "p_notes" "text" DEFAULT NULL::"text", "p_created_by" "uuid" DEFAULT NULL::"uuid", "p_supplier_id" "uuid" DEFAULT NULL::"uuid", "p_unit_cost" numeric DEFAULT NULL::numeric) RETURNS numeric
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_before NUMERIC(10,3); v_after NUMERIC(10,3);
  v_cost_before NUMERIC(10,2);
  v_price NUMERIC(12,4);
  v_base NUMERIC;
  v_author uuid := CASE WHEN auth.role() = 'service_role' THEN p_created_by ELSE auth.uid() END;
BEGIN
  PERFORM public.assert_inventory_edit(p_tenant_id);
  IF p_movement_type NOT IN ('manual_add','manual_remove','adjustment','opening') THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_TYPE: %', p_movement_type USING ERRCODE = '22023';
  END IF;
  IF p_supplier_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = p_supplier_id AND s.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER' USING ERRCODE = '22023';
  END IF;
  -- CUMP: un prix d'achat n'a de sens que pour une reception, et il doit
  -- tenir dans la colonne du cout (numeric(10,2)).
  IF p_unit_cost IS NOT NULL THEN
    IF p_movement_type <> 'manual_add' OR p_delta IS NULL OR p_delta <= 0 THEN
      RAISE EXCEPTION 'INVALID_UNIT_COST: prix accepte pour une reception seulement' USING ERRCODE = '22023';
    END IF;
    v_price := round(p_unit_cost, 4);
    IF v_price <= 0 OR v_price > 99999999.99 THEN
      RAISE EXCEPTION 'INVALID_UNIT_COST: %', p_unit_cost USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT current_stock, cost_per_unit INTO v_before, v_cost_before
    FROM public.ingredients WHERE id = p_ingredient_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INGREDIENT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  -- B142: une seule regle pour toutes les sorties, celle de la vente et de la
  -- perte: le stock bouge EXACTEMENT de la quantite (-5 + 3 = -2; 8 - 9 = -1),
  -- et le mouvement porte la quantite reelle.
  v_after := v_before + p_delta;
  -- Cout moyen pondere (seulement avec un prix). Un stock negatif ne fausse
  -- pas la moyenne: il compte pour 0, et le cout devient le prix recu.
  v_base := GREATEST(v_before, 0);
  UPDATE public.ingredients
    SET current_stock = v_after,
        cost_per_unit = CASE
          WHEN v_price IS NULL THEN cost_per_unit
          WHEN v_base = 0 THEN round(v_price, 2)
          ELSE round((v_base * v_cost_before + p_delta * v_price) / (v_base + p_delta), 2)
        END,
        updated_at = now()
    WHERE id = p_ingredient_id AND tenant_id = p_tenant_id;
  INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, notes, created_by, supplier_id, unit_cost)
  VALUES (p_tenant_id, p_ingredient_id, p_movement_type, v_after - v_before, p_notes, v_author, p_supplier_id, v_price);

  PERFORM public.sync_menu_availability(p_tenant_id, p_ingredient_id, v_before, v_after);

  RETURN v_after;
END; $$;

ALTER TABLE public.ingredients
  ALTER COLUMN cost_per_unit TYPE numeric(10,2);

ALTER TABLE public.recipes DROP CONSTRAINT recipes_ingredient_id_fkey;
ALTER TABLE public.recipes
  ADD CONSTRAINT recipes_ingredient_id_fkey
  FOREIGN KEY (ingredient_id) REFERENCES public.ingredients(id) ON DELETE CASCADE;

DROP TRIGGER IF EXISTS trg_tracer_effacement_registre ON public.tenants;
DROP FUNCTION IF EXISTS public.tracer_effacement_registre_restaurant();

DROP TRIGGER IF EXISTS trg_registre_stock_immuable ON public.stock_movements;
DROP TRIGGER IF EXISTS trg_registre_stock_non_vidable ON public.stock_movements;
DROP FUNCTION IF EXISTS public.registre_stock_mouvements_immuables();
DROP FUNCTION IF EXISTS public.autoriser_effacement_registre_stock(uuid[], text);

ALTER TABLE public.stock_movements DROP CONSTRAINT stock_movements_ingredient_id_fkey;
ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_ingredient_id_fkey
  FOREIGN KEY (ingredient_id) REFERENCES public.ingredients(id) ON DELETE CASCADE;

GRANT UPDATE, DELETE, TRUNCATE ON TABLE public.stock_movements TO service_role;
GRANT SELECT ON TABLE public.stock_movements TO anon;

DROP INDEX IF EXISTS public.idx_stock_movements_reference;

COMMIT;

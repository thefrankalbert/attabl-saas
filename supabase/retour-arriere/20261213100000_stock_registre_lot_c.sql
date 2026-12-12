-- Retour arriere de 20261213100000_stock_registre_lot_c.sql.
-- Aucune donnee n'est touchee : on retire l'index, le declencheur, la voie
-- d'effacement, on remet la cle ON DELETE CASCADE, les privileges d'avant et
-- le corps d'origine de reset_tenant_data (recopie de supabase/schema.sql,
-- instantane anterieur au lot C).
-- Les lignes ecrites dans platform_audit_log par la voie d'effacement
-- (action 'stock_ledger.erase_authorized') restent : c'est un journal.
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

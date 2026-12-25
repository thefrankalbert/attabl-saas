-- Journal des commandes supprimees : la base ecrit elle-meme la ligne du journal
-- d'audit, dans la meme transaction que la suppression. Si la ligne ne peut pas
-- s'ecrire, rien n'est supprime ; si la suppression est annulee, la ligne aussi.
--
-- Une ligne par restaurant et par suppression (une suppression groupee de 200
-- commandes = une ligne), a la forme que l'ecran du journal lit deja :
-- old_data = {orderIds, orders: [...]}. Aucune donnee du client (nom, telephone,
-- adresse, chambre, notes). L'auteur est auth.uid(), vide pour le service.
--
-- Sans ligne :
--   - effacement d'un restaurant (cascade depuis tenants) : son journal part avec
--     lui, et une ligne qui le nomme serait refusee par la cle etrangere ;
--   - reset_tenant_data : la route ecrit deja sa trace, avant l'effacement.
--
-- ORDRE : appliquer en production AVANT LA FUSION du code. Une fusion sur main est
-- mise en ligne toute seule, et le nouveau code n'ecrit plus la ligne lui-meme.
-- Verifier d'abord que le declencheur existe ; cette requete doit rendre une ligne :
--   select tgenabled from pg_trigger
--    where tgname = 'trg_journal_commandes_supprimees' and tgrelid = 'public.orders'::regclass;
-- Entre les deux, une suppression donne deux lignes. Retour arriere : le code
-- d'abord, puis supabase/retour-arriere/20261231090000_journal_commandes_supprimees.sql.
-- Rejouable : supabase/schema.sql contient deja ces objets.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION "private"."journaliser_commandes_supprimees"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  -- Reserve au service (service_role, ou connexion directe sans role dans le
  -- jeton) : aucun autre role ne prend cette sortie.
  -- Le jeton est lu ici sans auth.uid(), qui leve une erreur sur un jeton de
  -- service sans identifiant valide : la remise a zero echouerait.
  IF current_setting('attabl.remise_a_zero', true) = 'on'
     AND coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
         IN ('service_role', '') THEN
    RETURN NULL;
  END IF;

  PERFORM private.journaliser(
            s.tenant_id, 'delete', 'order',
            CASE WHEN count(*) = 1 THEN (array_agg(s.id))[1] END,
            NULL,
            jsonb_build_object(
              'orderIds', jsonb_agg(s.id ORDER BY s.created_at, s.id),
              'orders', jsonb_agg(jsonb_build_object(
                'id', s.id,
                'order_number', s.order_number,
                'status', s.status,
                'payment_status', s.payment_status,
                'total', s.total,
                'tip_amount', s.tip_amount,
                'paid_at', s.paid_at,
                'table_number', s.table_number,
                'created_at', s.created_at) ORDER BY s.created_at, s.id)))
     FROM supprimees s
    -- Un restaurant en cours d'effacement n'est deja plus la.
    WHERE EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = s.tenant_id)
    GROUP BY s.tenant_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION "private"."journaliser_commandes_supprimees"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE TRIGGER "trg_journal_commandes_supprimees"
  AFTER DELETE ON "public"."orders"
  REFERENCING OLD TABLE AS "supprimees"
  FOR EACH STATEMENT EXECUTE FUNCTION "private"."journaliser_commandes_supprimees"();

-- Corps stocke, plus les deux lignes attabl.remise_a_zero.
CREATE OR REPLACE FUNCTION "public"."reset_tenant_data"("p_tenant_id" "uuid", "p_reset_type" "text") RETURNS json
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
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

    -- La remise a zero a deja sa trace, unique et ecrite avant l'effacement :
    -- le journal des commandes supprimees n'en ajoute pas une seconde.
    PERFORM pg_catalog.set_config('attabl.remise_a_zero', 'on', true);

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
      -- Lot C stock: le registre est en ajout seul. La remise a zero l'efface
      -- par la voie explicite, tracee dans platform_audit_log.
      PERFORM public.autoriser_effacement_registre_stock(ARRAY[p_tenant_id], 'reset_tenant_data(all)');
      WITH del_mov AS (
        DELETE FROM stock_movements WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO movements_deleted FROM del_mov;
      PERFORM pg_catalog.set_config('attabl.effacement_registre_stock', '', true);
      PERFORM pg_catalog.set_config('attabl.effacement_registre_jeton', '', true);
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

    PERFORM pg_catalog.set_config('attabl.remise_a_zero', '', true);

    RETURN json_build_object(
      'reset_type', p_reset_type,
      'orders_deleted', orders_deleted,
      'items_deleted', items_deleted,
      'movements_deleted', movements_deleted,
      'coupons_reset', coupons_reset
    );
  END;
  $$;

COMMIT;

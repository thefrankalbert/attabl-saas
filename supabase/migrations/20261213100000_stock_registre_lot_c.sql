-- Programme STOCK, lot C : registre de stock conserve et indexe.
-- Etude : side-session-notes etude-moteur-stock.md (D7, D8, N2, N3).
--
-- POURQUOI.
--   D7  destock_order et restock_order demandent a chaque commande "cette
--       reference a-t-elle deja un mouvement de ce type ?" (anti-doublon du
--       rejeu hors ligne). Aucun index ne portait sur reference_id : parcours de
--       tout le registre de TOUS les restaurants, sous verrou. Mesure sur
--       100 000 mouvements : 7,2 ms -> 0,04 ms avec l'index.
--   D8  Supprimer un produit effacait tout son historique (cle ON DELETE
--       CASCADE). La cle devient RESTRICT : un produit qui a des mouvements ne
--       se supprime plus, il se desactive (is_active, deja propose par l'ecran).
--       Un produit SANS mouvement se supprime encore : c'est l'annulation d'une
--       creation ratee (createIngredient), aucune trace a perdre.
--   N2  Aucun declencheur n'interdisait UPDATE / DELETE sur le registre, et
--       service_role avait tous les droits. Desormais le registre est en ajout
--       seul, pour TOUS les roles (proprietaire de la base compris) :
--         - UPDATE refuse. Seule exception : la cle fournisseur ON DELETE SET
--           NULL (un fournisseur supprime), et seulement si rien d'autre ne
--           change et que le fournisseur n'existe plus.
--         - DELETE refuse, sauf par la voie explicite et tracee
--           `autoriser_effacement_registre_stock` (reset_tenant_data,
--           scripts/effacer-tenants-test) ou quand le restaurant lui-meme
--           n'existe plus (cascade de sa suppression : fin de vie du
--           restaurant, pas reecriture de l'historique d'un restaurant vivant).
--         - TRUNCATE refuse.
--       service_role perd UPDATE, DELETE et TRUNCATE (il garde INSERT et
--       SELECT : seeds et tests inserent, le serveur lit).
--   N3  anon avait SELECT sur le registre. La RLS ne laissait rien passer, et
--       aucun usage public n'existe (verifie : src/ ne lit le registre que par
--       la RPC get_stock_movements_page, accordee a authenticated). Retire.
--
-- Motif repris de pgledger (https://github.com/pgr0ss/pgledger, licence MIT) :
-- un registre en ajout seul dont les corrections passent par de nouvelles
-- ecritures. Aucune ligne de code de pgledger n'est reprise (pgledger ne
-- protege d'ailleurs pas son registre contre UPDATE) ; le declencheur suit
-- la regle ERPNext / Tryton "un mouvement fait ne se modifie ni ne s'efface".
--
-- VERROUS. lock_timeout court : si une caisse tient le registre, la migration
-- echoue au lieu de bloquer les ventes. La cle est posee NOT VALID (instantane)
-- puis validee (verrou SHARE UPDATE EXCLUSIVE, les ecritures continuent).
-- Retour arriere : supabase/retour-arriere/20261213100000_stock_registre_lot_c.sql.

SET lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- D7 : index du controle anti-doublon
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_stock_movements_reference
  ON public.stock_movements USING btree (reference_id, movement_type)
  WHERE reference_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- D8 : un produit avec historique ne se supprime plus
-- ---------------------------------------------------------------------------
ALTER TABLE public.stock_movements
  DROP CONSTRAINT stock_movements_ingredient_id_fkey;
ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_ingredient_id_fkey
  FOREIGN KEY (ingredient_id) REFERENCES public.ingredients(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE public.stock_movements
  VALIDATE CONSTRAINT stock_movements_ingredient_id_fkey;

-- ---------------------------------------------------------------------------
-- N2 : voie explicite et tracee pour effacer le registre d'un restaurant
-- ---------------------------------------------------------------------------
-- Pose, pour la transaction en cours seulement, la liste des restaurants dont
-- le registre peut etre efface, et ecrit une ligne par restaurant dans
-- platform_audit_log (journal de plateforme : il survit a la suppression du
-- restaurant, sa cle est ON DELETE SET NULL). Appelable par le proprietaire de
-- la base seulement : ni anon, ni authenticated, ni service_role (l'API ne peut
-- donc pas ouvrir cette voie).
CREATE OR REPLACE FUNCTION public.autoriser_effacement_registre_stock(p_tenant_ids uuid[], p_motif text)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF p_tenant_ids IS NULL OR cardinality(p_tenant_ids) = 0 OR array_position(p_tenant_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'autoriser_effacement_registre_stock: liste de restaurants vide ou incomplete'
      USING ERRCODE = '22023';
  END IF;
  IF nullif(btrim(p_motif), '') IS NULL THEN
    RAISE EXCEPTION 'autoriser_effacement_registre_stock: motif obligatoire'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.platform_audit_log (action, target_type, target_id, tenant_id, reason, metadata)
  SELECT 'stock_ledger.erase_authorized', 'tenant', t.id, t.id, btrim(p_motif),
         jsonb_build_object('mouvements',
           (SELECT count(*) FROM public.stock_movements sm WHERE sm.tenant_id = t.id))
    FROM public.tenants t
   WHERE t.id = ANY (p_tenant_ids);

  -- Local a la transaction : retire au COMMIT ou au ROLLBACK, jamais herite.
  PERFORM pg_catalog.set_config('attabl.effacement_registre_stock',
                                array_to_string(p_tenant_ids, ','), true);
END;
$$;

REVOKE ALL ON FUNCTION public.autoriser_effacement_registre_stock(uuid[], text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.autoriser_effacement_registre_stock(uuid[], text) FROM anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- N2 : registre en ajout seul
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER : current_user reste celui qui ecrit (un declencheur de
-- garde en DEFINER verrait toujours le proprietaire).
CREATE OR REPLACE FUNCTION public.registre_stock_mouvements_immuables()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Le registre de stock ne se vide pas'
      USING ERRCODE = '42501', HINT = 'registre_stock_immuable';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Seule ecriture toleree : la cle fournisseur ON DELETE SET NULL. Rien
    -- d'autre ne bouge, et le fournisseur n'existe vraiment plus.
    IF OLD.supplier_id IS NOT NULL AND NEW.supplier_id IS NULL
       AND (to_jsonb(NEW) - 'supplier_id') = (to_jsonb(OLD) - 'supplier_id')
       AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = OLD.supplier_id) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Un mouvement de stock ne se modifie pas : corriger par un nouveau mouvement'
      USING ERRCODE = '42501', HINT = 'registre_stock_immuable';
  END IF;

  -- DELETE
  IF OLD.tenant_id::text = ANY (string_to_array(
       coalesce(current_setting('attabl.effacement_registre_stock', true), ''), ',')) THEN
    RETURN OLD;
  END IF;
  -- Cascade de la suppression du restaurant : il n'existe deja plus.
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Un mouvement de stock ne se supprime pas (voie autorisee : autoriser_effacement_registre_stock)'
    USING ERRCODE = '42501', HINT = 'registre_stock_immuable';
END;
$$;

REVOKE ALL ON FUNCTION public.registre_stock_mouvements_immuables() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_registre_stock_immuable ON public.stock_movements;
CREATE TRIGGER trg_registre_stock_immuable
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.registre_stock_mouvements_immuables();

DROP TRIGGER IF EXISTS trg_registre_stock_non_vidable ON public.stock_movements;
CREATE TRIGGER trg_registre_stock_non_vidable
  BEFORE TRUNCATE ON public.stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.registre_stock_mouvements_immuables();

-- N2 / N3 : privileges
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.stock_movements FROM service_role;
REVOKE SELECT ON TABLE public.stock_movements FROM anon;

-- ---------------------------------------------------------------------------
-- reset_tenant_data : passe par la voie explicite et tracee
-- ---------------------------------------------------------------------------
-- Corps recopie de supabase/schema.sql (instantane de production). Seuls
-- changements : l'appel a autoriser_effacement_registre_stock avant
-- l'effacement du registre, et le retrait de l'autorisation juste apres.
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
      -- Lot C stock: le registre est en ajout seul. La remise a zero l'efface
      -- par la voie explicite, tracee dans platform_audit_log.
      PERFORM public.autoriser_effacement_registre_stock(ARRAY[p_tenant_id], 'reset_tenant_data(all)');
      WITH del_mov AS (
        DELETE FROM stock_movements WHERE tenant_id = p_tenant_id RETURNING 1
      ) SELECT count(*) INTO movements_deleted FROM del_mov;
      PERFORM pg_catalog.set_config('attabl.effacement_registre_stock', '', true);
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

RESET lock_timeout;

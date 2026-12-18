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
--   D5  Le cout d'achat d'un produit en g ou en cl est un cout au gramme ou au
--       centilitre : 385 F/kg = 0,385 F/g. ingredients.cost_per_unit,
--       numeric(10,2), l'arrondissait a 0,39 (+1,3 % sur la valeur du stock,
--       les marges et les pertes ; 4 F/kg devenait 0). Il passe en
--       numeric(12,4), comme stock_movements.unit_cost, et
--       adjust_ingredient_stock_tx arrondit a 4 decimales.
--   Recettes : recipes.ingredient_id passe aussi en RESTRICT (etude, lot C).
--       Supprimer un produit utilise dans une recette effacait ses lignes de
--       recette sans rien dire ; c'est refuse, le produit se desactive.
--   Trace : chaque effacement du registre laisse une ligne dans
--       platform_audit_log. Voie explicite : la ligne est ecrite par
--       autoriser_effacement_registre_stock ET exigee par le declencheur (le
--       drapeau seul, pose a la main, ne suffit plus : la ligne porte un jeton
--       que le drapeau seul ne porte pas). Suppression d'un
--       restaurant : un declencheur sur tenants ecrit la ligne (qui, quand,
--       combien de mouvements, quel restaurant) si la voie ne l'a pas deja fait.
--   Ecart assume avec l'etude : la politique DELETE des produits est GARDEE.
--       createIngredient en a besoin pour annuler une creation dont le stock
--       d'ouverture a echoue, et les deux cles RESTRICT font qu'elle ne peut
--       plus supprimer qu'un produit sans mouvement ni recette : rien a perdre.
--   Limite connue : le proprietaire de la base (editeur SQL) peut toujours
--       desactiver un declencheur ou poser session_replication_role. Le
--       declencheur est une garde contre l'accident et contre l'API (les
--       droits UPDATE/DELETE sont retires a service_role), pas contre lui.
--
-- Motif repris de pgledger (https://github.com/pgr0ss/pgledger, licence MIT) :
-- un registre en ajout seul dont les corrections passent par de nouvelles
-- ecritures. Aucune ligne de code de pgledger n'est reprise (pgledger ne
-- protege d'ailleurs pas son registre contre UPDATE) ; le declencheur suit
-- la regle ERPNext / Tryton "un mouvement fait ne se modifie ni ne s'efface".
--
-- VERROUS. lock_timeout court : si une caisse tient le registre ou les
-- produits, la migration echoue en 5 s au lieu de bloquer les ventes. La
-- migration se joue en UNE transaction (--single-transaction) : les ALTER
-- TABLE prennent un verrou ACCESS EXCLUSIVE sur stock_movements, ingredients
-- et recipes, et CREATE TRIGGER un verrou SHARE ROW EXCLUSIVE sur tenants (les
-- ecritures sur les restaurants attendent, les lectures passent), gardes jusqu'au COMMIT (le decoupage NOT VALID / VALIDATE n'y
-- change rien dans une seule transaction). Le changement de type de
-- cost_per_unit reecrit la table ingredients. Tables petites (prod : 14
-- produits, 21 mouvements) : quelques millisecondes, mais A APPLIQUER HORS
-- SERVICE, car pendant l'attente du verrou les ventes font la queue.
-- Retour arriere : supabase/retour-arriere/20261213130000_stock_registre_lot_c.sql.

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
  FOREIGN KEY (ingredient_id) REFERENCES public.ingredients(id) ON DELETE RESTRICT;

-- Meme regle pour les recettes : plus d'effacement silencieux.
ALTER TABLE public.recipes
  DROP CONSTRAINT recipes_ingredient_id_fkey;
ALTER TABLE public.recipes
  ADD CONSTRAINT recipes_ingredient_id_fkey
  FOREIGN KEY (ingredient_id) REFERENCES public.ingredients(id) ON DELETE RESTRICT;

-- ---------------------------------------------------------------------------
-- D5 : cout d'achat a 4 decimales
-- ---------------------------------------------------------------------------
ALTER TABLE public.ingredients
  ALTER COLUMN cost_per_unit TYPE numeric(12,4);

-- Corps recopie de supabase/schema.sql. Seuls changements : v_cost_before en
-- NUMERIC(12,4) et l'arrondi du cout moyen a 4 decimales (au lieu de 2).
CREATE OR REPLACE FUNCTION public.adjust_ingredient_stock_tx(p_tenant_id uuid, p_ingredient_id uuid, p_delta numeric, p_movement_type text, p_notes text DEFAULT NULL::text, p_created_by uuid DEFAULT NULL::uuid, p_supplier_id uuid DEFAULT NULL::uuid, p_unit_cost numeric DEFAULT NULL::numeric) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_before NUMERIC(10,3); v_after NUMERIC(10,3);
  v_cost_before NUMERIC(12,4);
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
  -- tenir dans la colonne du cout (numeric(12,4)).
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
          WHEN v_base = 0 THEN v_price
          ELSE round((v_base * v_cost_before + p_delta * v_price) / (v_base + p_delta), 4)
        END,
        updated_at = now()
    WHERE id = p_ingredient_id AND tenant_id = p_tenant_id;
  INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, notes, created_by, supplier_id, unit_cost)
  VALUES (p_tenant_id, p_ingredient_id, p_movement_type, v_after - v_before, p_notes, v_author, p_supplier_id, v_price);

  PERFORM public.sync_menu_availability(p_tenant_id, p_ingredient_id, v_before, v_after);

  RETURN v_after;
END; $$;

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
DECLARE
  v_jeton text := pg_catalog.gen_random_uuid()::text;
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
           (SELECT count(*) FROM public.stock_movements sm WHERE sm.tenant_id = t.id),
           'jeton', v_jeton)
    FROM public.tenants t
   WHERE t.id = ANY (p_tenant_ids);

  -- Local a la transaction : retire au COMMIT ou au ROLLBACK, jamais herite.
  PERFORM pg_catalog.set_config('attabl.effacement_registre_stock',
                                array_to_string(p_tenant_ids, ','), true);
  -- Le jeton lie le drapeau a CETTE autorisation : un drapeau repose a la
  -- main plus tard dans la transaction (sans le jeton) ne rouvre pas la voie.
  PERFORM pg_catalog.set_config('attabl.effacement_registre_jeton', v_jeton, true);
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

  -- DELETE. Voie explicite : le drapeau ET la ligne d'audit que
  -- autoriser_effacement_registre_stock a ecrite dans cette transaction
  -- (created_at = now(), l'heure de debut de la transaction) avec le jeton en
  -- cours. Le drapeau seul, pose a la main par set_config, ne suffit pas.
  -- (Meme condition dans tracer_effacement_registre_restaurant.)
  IF OLD.tenant_id::text = ANY (string_to_array(
       coalesce(current_setting('attabl.effacement_registre_stock', true), ''), ','))
     AND EXISTS (SELECT 1 FROM public.platform_audit_log a
                  WHERE a.target_type = 'tenant' AND a.target_id = OLD.tenant_id
                    AND a.action = 'stock_ledger.erase_authorized'
                    AND a.created_at = now()
                    AND a.metadata ->> 'jeton' =
                        nullif(current_setting('attabl.effacement_registre_jeton', true), '')) THEN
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
REVOKE ALL ON FUNCTION public.registre_stock_mouvements_immuables() FROM anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_registre_stock_immuable ON public.stock_movements;
CREATE TRIGGER trg_registre_stock_immuable
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.registre_stock_mouvements_immuables();

DROP TRIGGER IF EXISTS trg_registre_stock_non_vidable ON public.stock_movements;
CREATE TRIGGER trg_registre_stock_non_vidable
  BEFORE TRUNCATE ON public.stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.registre_stock_mouvements_immuables();

-- Trace de l'effacement par la suppression d'un restaurant (cascade).
-- SECURITY DEFINER : ecrire au journal ne doit pas dependre des droits de
-- celui qui supprime (sinon la suppression echouerait). Le "qui" est lu ici :
-- l'utilisateur du jeton (appel par l'API) et session_user (editeur SQL,
-- scripts). Le jeton est lu en tolerant un reglage vide (session hors API) et
-- un sub qui n'est pas un uuid (auteur inconnu : NULL, la suppression passe).
CREATE OR REPLACE FUNCTION public.tracer_effacement_registre_restaurant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_n bigint;
  v_sub text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub';
  v_acteur uuid := CASE WHEN v_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                        THEN v_sub::uuid END;
BEGIN
  -- Deja trace par la voie explicite (effacer-tenants-test) : pas de doublon.
  -- Meme condition que la garde du registre : drapeau ET ligne d'audit de
  -- cette transaction avec le jeton en cours. Le drapeau seul ne dispense pas
  -- de la trace.
  IF OLD.id::text = ANY (string_to_array(
       coalesce(current_setting('attabl.effacement_registre_stock', true), ''), ','))
     AND EXISTS (SELECT 1 FROM public.platform_audit_log a
                  WHERE a.target_type = 'tenant' AND a.target_id = OLD.id
                    AND a.action = 'stock_ledger.erase_authorized'
                    AND a.created_at = now()
                    AND a.metadata ->> 'jeton' =
                        nullif(current_setting('attabl.effacement_registre_jeton', true), '')) THEN
    RETURN OLD;
  END IF;
  SELECT count(*) INTO v_n FROM public.stock_movements sm WHERE sm.tenant_id = OLD.id;
  IF v_n > 0 THEN
    INSERT INTO public.platform_audit_log
      (actor_user_id, action, target_type, target_id, target_label, tenant_id, reason, metadata)
    VALUES (v_acteur, 'stock_ledger.erased_with_tenant', 'tenant', OLD.id, OLD.name, OLD.id,
            'suppression du restaurant',
            jsonb_build_object('mouvements', v_n, 'slug', OLD.slug, 'role', session_user));
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.tracer_effacement_registre_restaurant() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tracer_effacement_registre_restaurant() FROM anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_tracer_effacement_registre ON public.tenants;
CREATE TRIGGER trg_tracer_effacement_registre
  BEFORE DELETE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tracer_effacement_registre_restaurant();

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

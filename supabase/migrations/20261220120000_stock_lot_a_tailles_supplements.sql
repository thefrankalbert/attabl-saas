-- Stock lot A (stock-batterie-tests.md, cas 3 et 4, constats N1 et D1) :
-- recettes par taille et par supplement, taille gardee sur la ligne vendue.
--
-- Modele : `recipes` garde une ligne par (plat, taille, supplement, ingredient).
-- Ni taille ni supplement : ligne commune (comportement d'avant). Une taille :
-- ligne propre a cette taille. Un supplement : deduite une fois par supplement
-- choisi et par unite. `order_items.variant_id` garde la taille vendue ; pas de
-- cle etrangere, pour qu'aucune suppression de taille ne reecrive une ligne de
-- commande (elle est controlee a la creation par create_order_with_items).

-- Rejouable : supabase/schema.sql porte deja ces objets et run-pgtap.sh rejoue
-- les migrations posterieures a son marqueur. En production la colonne
-- n'existe pas (verifie en lecture seule le 20/12) : tout le bloc s'applique.
DO $lot_a$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'recipes' AND column_name = 'variant_id'
  ) THEN
    ALTER TABLE public.recipes
      ADD COLUMN variant_id uuid REFERENCES public.item_price_variants(id) ON DELETE CASCADE,
      ADD COLUMN modifier_id uuid REFERENCES public.item_modifiers(id) ON DELETE CASCADE,
      ADD CONSTRAINT recipes_une_seule_portee CHECK (variant_id IS NULL OR modifier_id IS NULL);
    ALTER TABLE public.recipes DROP CONSTRAINT recipes_menu_item_id_ingredient_id_key;
    ALTER TABLE public.recipes ADD CONSTRAINT recipes_ligne_unique
      UNIQUE NULLS NOT DISTINCT (menu_item_id, variant_id, modifier_id, ingredient_id);
    CREATE INDEX idx_recipes_variant ON public.recipes (variant_id) WHERE variant_id IS NOT NULL;
    CREATE INDEX idx_recipes_modifier ON public.recipes (modifier_id) WHERE modifier_id IS NOT NULL;

    ALTER TABLE public.order_items ADD COLUMN variant_id uuid;
  END IF;
END
$lot_a$;
COMMENT ON COLUMN public.order_items.variant_id IS
  'Taille vendue (item_price_variants.id), controlee a la creation. Sert a la deduction du stock.';

-- Une seule regle de calcul pour la deduction, la part servie et les marges :
-- quantite totale de chaque ingredient pour chaque ligne de commande.
CREATE OR REPLACE FUNCTION private.besoins_lignes(p_tenant_id uuid, p_lignes uuid[])
RETURNS TABLE (order_item_id uuid, ingredient_id uuid, quantite numeric)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT oi.id, r.ingredient_id,
         r.quantity_needed * oi.quantity
           * CASE WHEN r.modifier_id IS NULL THEN 1 ELSE m.n END
    FROM public.order_items oi
    JOIN public.recipes r
      ON r.menu_item_id = oi.menu_item_id AND r.tenant_id = p_tenant_id
    -- Un supplement pris deux fois sur la ligne compte deux fois. Un
    -- identifiant illisible ne correspond a rien, sans erreur.
    LEFT JOIN LATERAL (
      SELECT count(*) AS n
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(oi.modifiers) = 'array'
                                       THEN oi.modifiers ELSE '[]'::jsonb END) e
       WHERE e->>'id' = r.modifier_id::text
    ) m ON r.modifier_id IS NOT NULL
   WHERE oi.id = ANY (p_lignes)
     AND oi.tenant_id = p_tenant_id
     AND (r.variant_id IS NULL OR r.variant_id = oi.variant_id)
     AND (r.modifier_id IS NULL OR m.n > 0)
$$;

-- Quand un plat ne peut plus etre servi : une ligne commune en rupture, ou,
-- pour un plat a tailles, chaque taille en rupture. Un supplement ne masque
-- jamais le plat (la vente passe avec une alerte, cas 18 du plan).
CREATE OR REPLACE FUNCTION private.plat_en_rupture(p_tenant_id uuid, p_menu_item_id uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH manque AS (
    SELECT r.variant_id
      FROM public.recipes r
      JOIN public.ingredients i
        ON i.id = r.ingredient_id AND i.tenant_id = p_tenant_id
     WHERE r.menu_item_id = p_menu_item_id
       AND r.tenant_id = p_tenant_id
       AND r.modifier_id IS NULL
       AND i.is_active = true
       AND i.current_stock <= 0
  )
  SELECT EXISTS (SELECT 1 FROM manque WHERE variant_id IS NULL)
      OR (EXISTS (SELECT 1 FROM public.item_price_variants v
                   WHERE v.menu_item_id = p_menu_item_id AND v.tenant_id = p_tenant_id)
          AND NOT EXISTS (SELECT 1 FROM public.item_price_variants v
                           WHERE v.menu_item_id = p_menu_item_id AND v.tenant_id = p_tenant_id
                             AND NOT EXISTS (SELECT 1 FROM manque m WHERE m.variant_id = v.id)))
$$;

REVOKE ALL ON FUNCTION private.besoins_lignes(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.plat_en_rupture(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION "public"."enforce_recipe_same_tenant"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.ingredients i
     WHERE i.id = NEW.ingredient_id AND i.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'ingredient belongs to another restaurant' USING ERRCODE = '23503';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.menu_items mi
     WHERE mi.id = NEW.menu_item_id AND mi.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'menu item belongs to another restaurant' USING ERRCODE = '23503';
  END IF;
  -- Lot A: la taille ou le supplement d'une ligne appartient a CE plat.
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.item_price_variants v
     WHERE v.id = NEW.variant_id AND v.menu_item_id = NEW.menu_item_id
       AND v.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'size belongs to another dish' USING ERRCODE = '23503';
  END IF;
  IF NEW.modifier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.item_modifiers m
     WHERE m.id = NEW.modifier_id AND m.menu_item_id = NEW.menu_item_id
       AND m.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'supplement belongs to another dish' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "public"."create_order_with_items"("p_tenant_id" "uuid", "p_order_number" "text", "p_total" bigint, "p_table_number" "text" DEFAULT NULL::"text", "p_customer_name" "text" DEFAULT NULL::"text", "p_customer_phone" "text" DEFAULT NULL::"text", "p_notes" "text" DEFAULT NULL::"text", "p_service_type" "text" DEFAULT 'dine_in'::"text", "p_room_number" "text" DEFAULT NULL::"text", "p_delivery_address" "text" DEFAULT NULL::"text", "p_subtotal" bigint DEFAULT NULL::bigint, "p_tax_amount" bigint DEFAULT 0, "p_service_charge_amount" bigint DEFAULT 0, "p_discount_amount" bigint DEFAULT 0, "p_tip_amount" bigint DEFAULT 0, "p_coupon_id" "uuid" DEFAULT NULL::"uuid", "p_server_id" "uuid" DEFAULT NULL::"uuid", "p_display_currency" "text" DEFAULT NULL::"text", "p_preparation_zone" "text" DEFAULT 'kitchen'::"text", "p_items" "jsonb" DEFAULT '[]'::"jsonb", "p_client_request_id" "uuid" DEFAULT NULL::"uuid", "p_awaiting_validation" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_order_id uuid;
  v_order_number text;
  v_total bigint;
  v_item jsonb;
  v_session_id uuid;
  v_table_id uuid;
  v_lignes bigint;
  v_facteur numeric;
  v_variant uuid;
BEGIN
  IF p_client_request_id IS NOT NULL THEN
    SELECT id, order_number, total
      INTO v_order_id, v_order_number, v_total
      FROM orders
      WHERE tenant_id = p_tenant_id
        AND client_request_id = p_client_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object('orderId', v_order_id, 'orderNumber', v_order_number, 'total', v_total, 'deduplicated', true);
    END IF;
  END IF;

  -- Lot commandes, etape 8 (3.10) : le total est verifie EN BASE. Lignes en
  -- unites mineures : quantite x (prix + options). Les options portent leur
  -- prix en unites MAJEURES dans `modifiers` (comme sur la carte) : converties
  -- avec les decimales de la devise (0 pour XAF/XOF, 2 pour EUR/USD, la liste
  -- de tenants_currency_check). Le serveur applicatif calcule le total avec la
  -- meme formule (order-creation.ts).
  SELECT CASE WHEN coalesce(p_display_currency, t.currency) IN ('EUR', 'USD') THEN 100 ELSE 1 END
    INTO v_facteur
    FROM tenants t WHERE t.id = p_tenant_id;
  SELECT coalesce(sum(
           coalesce((e->>'quantity')::int, 1)
           * (coalesce((e->>'price_at_order')::bigint, 0)
              + round(coalesce((
                  SELECT sum((m->>'price')::numeric)
                    FROM jsonb_array_elements(
                           CASE WHEN jsonb_typeof(e->'modifiers') = 'array'
                                THEN e->'modifiers' ELSE '[]'::jsonb END) m
                ), 0) * coalesce(v_facteur, 1))::bigint)
         ), 0)
    INTO v_lignes
    FROM jsonb_array_elements(p_items) e;

  IF (p_subtotal IS NOT NULL AND p_subtotal <> v_lignes)
     OR p_total <> greatest(0, v_lignes - coalesce(p_discount_amount, 0))
                   + coalesce(p_tax_amount, 0) + coalesce(p_service_charge_amount, 0) THEN
    RAISE EXCEPTION 'Total de commande incoherent avec ses lignes'
      USING ERRCODE = '23514', HINT = 'orders_total_incoherent';
  END IF;

  IF p_table_number IS NOT NULL THEN
    SELECT t.id INTO v_table_id
      FROM tables t
      JOIN zones z ON z.id = t.zone_id
      JOIN venues v ON v.id = z.venue_id
      WHERE v.tenant_id = p_tenant_id
        AND (t.table_number = p_table_number OR t.display_name = p_table_number)
      ORDER BY (t.table_number = p_table_number) DESC, t.table_number, t.id
      LIMIT 1;
  END IF;

  IF p_table_number IS NOT NULL AND COALESCE(p_service_type, 'dine_in') = 'dine_in' THEN
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_tenant_id::text || ':' || p_table_number));
    SELECT id INTO v_session_id
      FROM table_sessions
      WHERE tenant_id = p_tenant_id AND table_number = p_table_number AND status = 'open'
      LIMIT 1;
    IF v_session_id IS NULL THEN
      INSERT INTO table_sessions (tenant_id, table_number) VALUES (p_tenant_id, p_table_number)
      RETURNING id INTO v_session_id;
    END IF;
  END IF;

  -- Lot commandes (3.10) : le numero est attribue DANS la transaction quand
  -- l'appelant n'en fournit pas. Un echec plus loin annule aussi l'increment du
  -- compteur : plus de trou, plus de numero "hors sequence".
  v_order_number := coalesce(p_order_number, public.next_order_number(p_tenant_id));

  INSERT INTO orders (
    tenant_id, order_number, status, total, table_number, table_id,
    customer_name, customer_phone, notes,
    service_type, room_number, delivery_address,
    subtotal, tax_amount, service_charge_amount,
    discount_amount, tip_amount, payment_status,
    coupon_id, server_id, display_currency, preparation_zone,
    client_request_id, session_id, awaiting_validation
  ) VALUES (
    p_tenant_id, v_order_number, 'pending', p_total, p_table_number, v_table_id,
    p_customer_name, p_customer_phone, p_notes,
    p_service_type, p_room_number, p_delivery_address,
    COALESCE(p_subtotal, p_total), p_tax_amount, p_service_charge_amount,
    p_discount_amount, p_tip_amount, 'pending',
    p_coupon_id, p_server_id, p_display_currency, p_preparation_zone,
    p_client_request_id, v_session_id, coalesce(p_awaiting_validation, false)
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    -- Taille vendue (lot A, N1): gardee par son identifiant, et seulement si
    -- elle appartient a cet article de ce restaurant.
    v_variant := NULLIF(v_item->>'variant_id', '')::uuid;
    IF v_variant IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM item_price_variants v
       WHERE v.id = v_variant
         AND v.menu_item_id = (v_item->>'menu_item_id')::uuid
         AND v.tenant_id = p_tenant_id
    ) THEN
      RAISE EXCEPTION 'Taille inconnue pour cet article' USING ERRCODE = '23503';
    END IF;
    INSERT INTO order_items (
      order_id, menu_item_id, item_name, item_name_en,
      quantity, price_at_order, customer_notes,
      modifiers, course, item_status, preparation_zone,
      selected_option, selected_variant, variant_id
    ) VALUES (
      v_order_id,
      (v_item->>'menu_item_id')::uuid,
      v_item->>'item_name',
      v_item->>'item_name_en',
      COALESCE((v_item->>'quantity')::int, 1),
      COALESCE((v_item->>'price_at_order')::bigint, 0),
      v_item->>'customer_notes',
      COALESCE(v_item->'modifiers', '[]'::jsonb),
      v_item->>'course',
      'pending',
      COALESCE(v_item->>'preparation_zone', 'kitchen'),
      v_item->'selected_option',
      v_item->'selected_variant',
      v_variant
    );
  END LOOP;

  RETURN jsonb_build_object('orderId', v_order_id, 'orderNumber', v_order_number, 'total', p_total);

EXCEPTION
  WHEN unique_violation THEN
    IF p_client_request_id IS NULL THEN RAISE; END IF;
    SELECT id, order_number, total
      INTO v_order_id, v_order_number, v_total
      FROM orders
      WHERE tenant_id = p_tenant_id AND client_request_id = p_client_request_id;
    IF NOT FOUND THEN RAISE; END IF;
    RETURN jsonb_build_object('orderId', v_order_id, 'orderNumber', v_order_number, 'total', v_total, 'deduplicated', true);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."destock_order"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count INT := 0;
  v_recipe RECORD;
  v_new_stock NUMERIC(10,3);
  v_required NUMERIC(10,3);
  v_ref uuid;
  v_status text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('destock_order:' || p_order_id::text));

  -- C.9 : la reference lisible d'une commande est son kitchen_id, plus son id.
  -- Lot commandes : la ligne de commande est verrouillee en partage, donc une
  -- annulation concurrente attend la fin du destockage (et retrouvera les
  -- mouvements a reintegrer) ; une commande deja annulee ne consomme rien.
  SELECT o.kitchen_id, o.status INTO v_ref, v_status
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR SHARE OF o;

  IF v_status = 'cancelled' THEN
    RETURN 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stock_movements
    WHERE tenant_id = p_tenant_id
      AND reference_id = v_ref
      AND movement_type = 'order_destock'
  ) THEN
    RETURN 0;
  END IF;

  -- D2 (lot B, corrige le 20/12 apres le panel Opus): les fiches de la
  -- commande sont lues en UNE requete (un seul instantane), triee par
  -- ingredient. Chaque UPDATE prend son verrou de ligne dans cet ordre fixe:
  -- deux ventes aux fiches croisees ne s'interbloquent plus (40P01).
  -- Le verrou pris par UPDATE est FOR NO KEY UPDATE: il ne bloque pas les
  -- verrous KEY SHARE des cles etrangeres (enregistrement d'une fiche,
  -- ouverture d'un inventaire). Un FOR UPDATE explicite les bloquait et
  -- creait un nouvel interblocage avec set_recipe_tx et open_stock_count.
  FOR v_recipe IN
    -- Lot A: lignes communes + taille de la ligne + supplements choisis.
    SELECT b.ingredient_id, b.quantite AS required
    FROM private.besoins_lignes(p_tenant_id, ARRAY(
           SELECT oi.id FROM public.order_items oi
            WHERE oi.order_id = p_order_id AND oi.tenant_id = p_tenant_id)) b
    ORDER BY b.ingredient_id, b.order_item_id
  LOOP
      v_required := v_recipe.required;

      -- C-048 (decision du proprietaire du 2026-11-12): on deduit ce qui est
      -- consomme, meme si le stock passe sous zero. Le stock reste juste (le
      -- registre explique chaque gramme) et le controle de stock bas, lance
      -- juste apres par schedule-destock, previent le restaurant.
      UPDATE public.ingredients
      SET current_stock = current_stock - v_required
      WHERE id = v_recipe.ingredient_id
        AND tenant_id = p_tenant_id
      RETURNING current_stock INTO v_new_stock;

      -- Ingredient disparu depuis la fiche technique: rien a deduire, et
      -- surtout pas de blocage du reste de la commande.
      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, created_by)
      VALUES (
        p_tenant_id, v_recipe.ingredient_id, 'order_destock',
        -v_required, v_ref, p_created_by
      );

      v_count := v_count + 1;
  END LOOP;

  -- Les plats a recalculer sont verrouilles une fois, par id, APRES les
  -- ingredients: deux ventes ne se croisent plus sur `menu_items`. Seuls les
  -- ingredients qui passent par zero sont concernes (sync ne touche qu'eux):
  -- une vente ordinaire ne verrouille aucun plat. Le stock lu ici est celui de
  -- nos propres lignes, deja verrouillees par les UPDATE ci-dessus.
  PERFORM 1
    FROM public.menu_items mi
   WHERE mi.tenant_id = p_tenant_id
     AND mi.id IN (
       SELECT r.menu_item_id FROM public.recipes r
        WHERE r.tenant_id = p_tenant_id
          AND r.ingredient_id IN (
            SELECT sm.ingredient_id
              FROM public.stock_movements sm
              JOIN public.ingredients i
                ON i.id = sm.ingredient_id AND i.tenant_id = p_tenant_id
             WHERE sm.reference_id = v_ref AND sm.tenant_id = p_tenant_id
               AND sm.movement_type = 'order_destock'
             GROUP BY sm.ingredient_id, i.current_stock
            HAVING (i.current_stock - SUM(sm.quantity) > 0) <> (i.current_stock > 0)))
   ORDER BY mi.id
     FOR NO KEY UPDATE OF mi;

  -- La disponibilite est recalculee APRES la boucle, jamais dedans.
  -- ORDRE DE VERROUS: tous les chemins stock prennent d'abord les lignes
  -- `ingredients`, puis `menu_items`. Appeler sync dans la boucle gardait un
  -- verrou sur `menu_items` pendant qu'on allait verrouiller l'ingredient
  -- suivant, ce qui fermait un cycle avec une reception de marchandise
  -- (`adjust_ingredient_stock_tx`, qui verrouille l'ingredient puis les plats):
  -- deadlock 40P01, et ce declencheur tourne sur le chemin chaud de la prise de
  -- commande. Partout: ingredients par id, puis plats par id (pre-verrou
  -- ci-dessus, et sync_menu_availability qui verrouille aussi par id).
  FOR v_recipe IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS delta
    FROM public.stock_movements sm
    WHERE sm.reference_id = v_ref
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'order_destock'
    GROUP BY sm.ingredient_id
    ORDER BY sm.ingredient_id
  LOOP
    SELECT current_stock INTO v_new_stock
    FROM public.ingredients
    WHERE id = v_recipe.ingredient_id AND tenant_id = p_tenant_id;
    -- delta est negatif: l'etat d'avant est `apres - delta`.
    PERFORM public.sync_menu_availability(
      p_tenant_id, v_recipe.ingredient_id, v_new_stock - v_recipe.delta, v_new_stock
    );
  END LOOP;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."restock_order"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count INT := 0;
  v_mov RECORD;
  v_new_stock NUMERIC(10,3);
  -- Ingredients effectivement recredites par CET appel, pour ne recalculer la
  -- disponibilite qu'apres la boucle (voir la note d'ordre de verrous).
  v_ids uuid[] := '{}';
  v_deltas numeric[] := '{}';
  v_i INT;
  v_ref uuid;
  v_loss numeric;
  v_back numeric;
BEGIN
  -- B123: verrou par commande, comme destock_order. Deux annulations
  -- simultanees lisaient toutes deux "pas encore de order_restock" avant que
  -- la premiere ne valide, et la seconde recreditait une deuxieme fois. Avec
  -- le verrou, la seconde attend la fin de la premiere puis voit ses lignes.
  PERFORM pg_advisory_xact_lock(hashtext('restock_order:' || p_order_id::text));

  -- C.9 : la reference lisible d'une commande est son kitchen_id, plus son id.
  SELECT o.kitchen_id INTO v_ref
    FROM public.orders o WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;

  -- Part servie lue dans le MEME instantane que le deduit (panel Opus 20/12):
  -- une ligne passee a "servie" pendant l'annulation ne peut plus etre vue
  -- pour un ingredient et pas pour l'autre.
  FOR v_mov IN
    WITH d AS (
      SELECT sm.ingredient_id, SUM(sm.quantity) AS net_destocked
      FROM public.stock_movements sm
      WHERE sm.reference_id = v_ref
        AND sm.tenant_id = p_tenant_id
        AND sm.movement_type = 'order_destock'
      GROUP BY sm.ingredient_id
      HAVING SUM(sm.quantity) < 0
    ), s AS (
      -- Lot A: meme calcul que la deduction (taille et supplements compris).
      SELECT b.ingredient_id, SUM(b.quantite) AS served_qty
      FROM private.besoins_lignes(p_tenant_id, ARRAY(
             SELECT oi.id FROM public.order_items oi
              WHERE oi.order_id = p_order_id
                AND oi.tenant_id = p_tenant_id
                AND oi.item_status = 'served')) b
      GROUP BY b.ingredient_id
    )
    SELECT d.ingredient_id, d.net_destocked, COALESCE(s.served_qty, 0) AS served_qty,
           (SELECT o.served_at IS NOT NULL FROM public.orders o
             WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id) AS served
    FROM d LEFT JOIN s ON s.ingredient_id = d.ingredient_id
    -- D2: meme ordre de verrous que destock_order.
    ORDER BY d.ingredient_id
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.stock_movements r
      WHERE r.reference_id = v_ref
        AND r.tenant_id = p_tenant_id
        AND r.movement_type = 'order_restock'
        AND r.ingredient_id = v_mov.ingredient_id
    ) THEN
      CONTINUE;
    END IF;

    -- D3 (lot B, 19/12, regle decidee par recommandation le 19/12, consigne du proprietaire): ce qui a ete
    -- SERVI puis annule a ete mange, rien n'en revient en stock. Toute la
    -- commande si elle est servie (served_at), sinon les seules lignes
    -- marquees servies (order_items.item_status), au plus ce qui a ete deduit.
    -- Le registre le dit: une remise de tout le deduit (+x), puis une perte
    -- "prep_waste" (-servi). Le stock ne remonte que du non servi, la somme du
    -- registre reste juste, et la ligne order_restock garde l'idempotence
    -- ci-dessus (un second appel ne refait rien).
    -- Limite assumee: pour des lignes servies une a une, la part servie se
    -- calcule avec la fiche technique ACTUELLE (la fiche n'est pas figee a la
    -- vente). Entre la vente et l'annulation: un ingredient retire de la fiche,
    -- une quantite de fiche baissee ou une ligne servie supprimee font revenir
    -- en stock une part mangee (stock trop haut); une quantite relevee compte
    -- du non servi en perte (stock trop bas, plafonne au deduit). Ferme par le
    -- lot "annulation d'une seule ligne" (consommation enregistree par ligne).
    -- Aucun cas en production au 20/12.
    v_loss := CASE
      WHEN v_mov.served THEN ABS(v_mov.net_destocked)
      ELSE LEAST(ABS(v_mov.net_destocked), v_mov.served_qty)
    END;
    v_back := ABS(v_mov.net_destocked) - v_loss;

    IF v_back > 0 THEN
      UPDATE public.ingredients
      SET current_stock = current_stock + v_back
      WHERE id = v_mov.ingredient_id
        AND tenant_id = p_tenant_id
      RETURNING current_stock INTO v_new_stock;

      IF NOT FOUND THEN
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, notes, created_by)
    VALUES (
      p_tenant_id, v_mov.ingredient_id, 'order_restock',
      ABS(v_mov.net_destocked), v_ref, 'Annulation / remboursement commande', p_created_by
    );
    IF v_loss > 0 THEN
      -- LOW-1 (panel du 19/12): marque de transaction lue par
      -- enforce_stock_movement_entitlement. Seule cette fonction peut poser la
      -- perte "plat servi puis annule" en fin d'essai.
      PERFORM set_config('attabl.perte_plat_servi', 'restock_order', true);
      INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, notes, created_by, reason_code)
      VALUES (
        p_tenant_id, v_mov.ingredient_id, 'loss',
        -v_loss, v_ref, 'Plat servi puis annule', p_created_by, 'prep_waste'
      );
      PERFORM set_config('attabl.perte_plat_servi', '', true);
    END IF;
    v_count := v_count + 1;

    IF v_back = 0 THEN
      CONTINUE;
    END IF;
    v_ids := v_ids || v_mov.ingredient_id;
    v_deltas := v_deltas || v_back;
  END LOOP;

  -- Meme raison que dans destock_order: `menu_items` apres `ingredients`,
  -- jamais entre deux. Les deltas sont accumules plutot que relus depuis le
  -- ledger, pour ne traiter QUE les ingredients recredites par cet appel (un
  -- restockage partiel anterieur ne doit pas etre rejoue comme une transition).
  PERFORM 1
    FROM public.menu_items mi
   WHERE mi.tenant_id = p_tenant_id
     AND mi.id IN (
       SELECT r.menu_item_id FROM public.recipes r
        WHERE r.tenant_id = p_tenant_id
          AND r.ingredient_id IN (SELECT unnest(v_ids)))
   ORDER BY mi.id
     FOR NO KEY UPDATE OF mi;
  FOR v_i IN 1 .. COALESCE(array_length(v_ids, 1), 0) LOOP
    SELECT current_stock INTO v_new_stock
    FROM public.ingredients
    WHERE id = v_ids[v_i] AND tenant_id = p_tenant_id;
    PERFORM public.sync_menu_availability(
      p_tenant_id, v_ids[v_i], v_new_stock - v_deltas[v_i], v_new_stock
    );
  END LOOP;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."sync_menu_availability"("p_tenant_id" "uuid", "p_ingredient_id" "uuid", "p_stock_before" numeric, "p_stock_after" numeric) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_ids uuid[];
BEGIN
  IF p_stock_before IS NULL OR p_stock_after IS NULL THEN
    RETURN;
  END IF;
  IF (p_stock_before > 0) = (p_stock_after > 0) THEN
    RETURN;
  END IF;

  SELECT array_agg(l.id) INTO v_ids
    FROM (
      SELECT mi.id
        FROM public.menu_items mi
       WHERE mi.tenant_id = p_tenant_id
         AND mi.id IN (
           SELECT r.menu_item_id FROM public.recipes r
            WHERE r.ingredient_id = p_ingredient_id AND r.tenant_id = p_tenant_id
              AND r.modifier_id IS NULL)
       ORDER BY mi.id
         FOR NO KEY UPDATE OF mi
    ) l;
  IF v_ids IS NULL THEN
    RETURN;
  END IF;

  IF p_stock_after <= 0 THEN
    UPDATE public.menu_items
    SET is_available = false,
        masque_par_stock = true
    WHERE tenant_id = p_tenant_id
      AND is_available = true
      AND id = ANY (v_ids)
      AND private.plat_en_rupture(p_tenant_id, id);
    RETURN;
  END IF;

  UPDATE public.menu_items mi
  SET is_available = true,
      masque_par_stock = false
  WHERE mi.tenant_id = p_tenant_id
    AND mi.is_available = false
    AND mi.masque_par_stock
    AND mi.id = ANY (v_ids)
    AND NOT private.plat_en_rupture(p_tenant_id, mi.id);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."set_recipe_tx"("p_tenant_id" "uuid", "p_menu_item_id" "uuid", "p_lines" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_line jsonb; v_ingredient_id uuid; v_qty numeric;
BEGIN
  PERFORM public.assert_inventory_edit(p_tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.menu_items mi WHERE mi.id = p_menu_item_id AND mi.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'MENU_ITEM_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb))
  LOOP
    v_ingredient_id := (v_line->>'ingredient_id')::uuid;
    v_qty := (v_line->>'quantity_needed')::numeric;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'INVALID_QUANTITY' USING ERRCODE = '22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ingredients i WHERE i.id = v_ingredient_id AND i.tenant_id = p_tenant_id AND i.is_active = true) THEN
      RAISE EXCEPTION 'INVALID_INGREDIENT' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  DELETE FROM public.recipes WHERE menu_item_id = p_menu_item_id AND tenant_id = p_tenant_id;
  -- Lot A: une ligne peut etre propre a une taille ou a un supplement du plat
  -- (verifie par trg_recette_meme_restaurant).
  INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed, notes, variant_id, modifier_id)
  SELECT p_tenant_id, p_menu_item_id, (line->>'ingredient_id')::uuid, (line->>'quantity_needed')::numeric, NULLIF(line->>'notes',''),
         NULLIF(line->>'variant_id','')::uuid, NULLIF(line->>'modifier_id','')::uuid
  FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) AS line;

  UPDATE public.menu_items mi
  SET is_available = true,
      masque_par_stock = false
  WHERE mi.id = p_menu_item_id
    AND mi.tenant_id = p_tenant_id
    AND mi.is_available = false
    -- B143: seul un plat masque PAR LE STOCK revient a la carte; un plat
    -- retire a la main par le restaurateur reste retire.
    AND mi.masque_par_stock
    AND NOT private.plat_en_rupture(p_tenant_id, mi.id);
END; $$;

CREATE OR REPLACE FUNCTION "public"."import_recipes_tx"("p_tenant_id" "uuid", "p_rows" "jsonb", "p_removals" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_row jsonb;
  v_menu_item_id uuid;
  v_ing_name text;
  v_ing_unit text;
  v_qty numeric;
  v_notes text;
  v_ingredient_id uuid;
  v_existed boolean;
  v_recipes_created int := 0;
  v_recipes_updated int := 0;
  v_ingredients_created int := 0;
  v_recipes_removed int := 0;
BEGIN
  PERFORM public.assert_inventory_edit(p_tenant_id);

  IF p_removals IS NOT NULL AND jsonb_typeof(p_removals) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_REMOVALS' USING ERRCODE = '22023';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb))
  LOOP
    v_menu_item_id := (v_row->>'menu_item_id')::uuid;
    v_ing_name     := btrim(v_row->>'ingredient_name');
    v_ing_unit     := v_row->>'unit';
    v_qty          := (v_row->>'quantity_needed')::numeric;
    v_notes        := NULLIF(btrim(COALESCE(v_row->>'notes','')), '');

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY' USING ERRCODE = '22023';
    END IF;
    IF v_ing_unit NOT IN ('kg','L','pièce','cl','g','bouteille') THEN
      RAISE EXCEPTION 'INVALID_UNIT: %', v_ing_unit USING ERRCODE = '22023';
    END IF;
    IF v_ing_name IS NULL OR v_ing_name = '' THEN
      RAISE EXCEPTION 'INVALID_INGREDIENT_NAME' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.menu_items mi
                   WHERE mi.id = v_menu_item_id AND mi.tenant_id = p_tenant_id) THEN
      RAISE EXCEPTION 'MENU_ITEM_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_ingredient_id
    FROM public.ingredients
    WHERE tenant_id = p_tenant_id AND lower(name) = lower(v_ing_name)
    ORDER BY is_active DESC, created_at
    LIMIT 1;

    IF v_ingredient_id IS NULL THEN
      INSERT INTO public.ingredients (tenant_id, name, unit)
      VALUES (p_tenant_id, v_ing_name, v_ing_unit)
      RETURNING id INTO v_ingredient_id;
      v_ingredients_created := v_ingredients_created + 1;
    END IF;

    SELECT EXISTS (SELECT 1 FROM public.recipes
                   WHERE menu_item_id = v_menu_item_id
                     AND ingredient_id = v_ingredient_id
                     AND variant_id IS NULL AND modifier_id IS NULL) INTO v_existed;

    INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed, notes)
    VALUES (p_tenant_id, v_menu_item_id, v_ingredient_id, v_qty, v_notes)
    ON CONFLICT (menu_item_id, variant_id, modifier_id, ingredient_id)
    DO UPDATE SET quantity_needed = EXCLUDED.quantity_needed, notes = EXCLUDED.notes;

    IF v_existed THEN v_recipes_updated := v_recipes_updated + 1;
    ELSE v_recipes_created := v_recipes_created + 1;
    END IF;
  END LOOP;

  -- Audit B84: retraits dans la meme transaction, filtres par restaurant.
  DELETE FROM public.recipes r
   USING jsonb_to_recordset(COALESCE(p_removals, '[]'::jsonb))
         AS x(menu_item_id uuid, ingredient_id uuid)
   WHERE r.tenant_id = p_tenant_id
     AND r.menu_item_id = x.menu_item_id
     AND r.ingredient_id = x.ingredient_id
     AND r.variant_id IS NULL AND r.modifier_id IS NULL;
  GET DIAGNOSTICS v_recipes_removed = ROW_COUNT;

  RETURN jsonb_build_object(
    'recipes_created', v_recipes_created,
    'recipes_updated', v_recipes_updated,
    'ingredients_created', v_ingredients_created,
    'recipes_removed', v_recipes_removed
  );
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_dish_margins"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone) RETURNS TABLE("item_id" "uuid", "item_name" "text", "quantity_sold" bigint, "revenue" bigint, "has_recipe" boolean, "cost_complete" boolean, "unit_cost" numeric, "food_cost_pct" numeric, "margin_pct" numeric)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_montants boolean;
BEGIN
  PERFORM public.assert_tenant_business_reports_menu(p_tenant_id);
  v_montants := private.montants_visibles(p_tenant_id);
  IF NOT v_montants THEN
    p_start_date := private.debut_journee_service(p_tenant_id, p_start_date);
    p_end_date := private.fin_journee_service(p_tenant_id, p_end_date);
  END IF;

  RETURN QUERY
  WITH lignes AS (
    SELECT oi.id AS ligne,
           oi.order_id AS cmd,
           oi.menu_item_id AS plat,
           oi.item_name,
           oi.quantity,
           (oi.quantity * oi.price_at_order)::numeric AS brut,
           COALESCE(o.discount_amount, 0)::numeric AS remise,
           SUM(oi.quantity * oi.price_at_order) OVER (PARTITION BY oi.order_id)::numeric AS total_lignes
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
     WHERE o.tenant_id = p_tenant_id
       AND o.created_at >= p_start_date
       AND o.created_at <= p_end_date
       AND o.status != 'cancelled'
       AND o.payment_status IN ('paid', 'partial')
  ),
  -- Part de remise de chaque ligne, en unites mineures entieres: part
  -- arrondie a l'inferieur, puis le reste de la commande va a sa ligne la plus
  -- grosse. La somme des parts d'une commande egale EXACTEMENT sa remise
  -- (1 000 sur 3 plats egaux: 334 + 333 + 333, jamais 999 ni 1 001).
  base AS (
    SELECT l.*,
           CASE WHEN l.total_lignes > 0
                THEN floor(l.remise * l.brut / l.total_lignes) ELSE 0 END AS part_base,
           row_number() OVER (PARTITION BY l.cmd ORDER BY l.brut DESC, l.ligne) AS rang
      FROM lignes l
  ),
  parts AS (
    SELECT b.*,
           b.part_base
             + CASE WHEN b.rang = 1 AND b.total_lignes > 0
                    THEN b.remise - SUM(b.part_base) OVER (PARTITION BY b.cmd)
                    ELSE 0 END AS part
      FROM base b
  ),
  -- Lot A: cout de chaque ligne vendue avec sa taille et ses supplements.
  couts AS (
    -- complet: chaque article reellement sorti pour cette ligne a un cout. Un
    -- supplement sans cout ne masque plus la marge des ventes sans ce supplement.
    SELECT b.order_item_id AS ligne, SUM(b.quantite * i.cost_per_unit) AS cout,
           bool_and(i.cost_per_unit > 0) AS complet
      FROM private.besoins_lignes(p_tenant_id, ARRAY(SELECT l.ligne FROM lignes l)) b
      JOIN ingredients i ON i.id = b.ingredient_id AND i.tenant_id = p_tenant_id
     GROUP BY b.order_item_id
  ),
  ventes AS (
    SELECT p.plat,
           MAX(p.item_name)::text AS nom,
           SUM(p.quantity)::bigint AS qte,
           SUM(p.brut - p.part)::bigint AS ca,
           SUM(c.cout) AS cout,
           bool_and(COALESCE(c.complet, true)) AS complet
      FROM parts p
      LEFT JOIN couts c ON c.ligne = p.ligne
     GROUP BY p.plat
  ),
  fiches AS (
    SELECT r.menu_item_id AS plat,
           bool_and(i.cost_per_unit > 0) AS complet
      FROM recipes r
      JOIN ingredients i ON i.id = r.ingredient_id AND i.tenant_id = r.tenant_id
     WHERE r.tenant_id = p_tenant_id
     GROUP BY r.menu_item_id
  )
  SELECT v.plat, v.nom, v.qte,
         CASE WHEN v_montants THEN v.ca END,
         (f.plat IS NOT NULL),
         CASE WHEN f.plat IS NULL THEN false ELSE COALESCE(v.complet, f.complet) END,
         CASE WHEN v_montants AND f.plat IS NOT NULL AND v.qte > 0
              THEN COALESCE(v.cout, 0) / v.qte END,
         -- Pourcentages toujours rendus (decision 6) : cout matiere et marge.
         CASE WHEN f.plat IS NOT NULL AND v.ca > 0 THEN round(COALESCE(v.cout, 0) * 100 / v.ca, 1) END,
         CASE WHEN f.plat IS NOT NULL AND v.ca > 0 THEN round(100 - COALESCE(v.cout, 0) * 100 / v.ca, 1) END
    FROM ventes v
    LEFT JOIN fiches f ON f.plat = v.plat
   -- Sans les montants, le classement ne suit pas le chiffre non plus.
   ORDER BY (CASE WHEN v_montants THEN v.ca ELSE v.qte END) DESC, v.nom ASC;
END;
$$;

DROP TRIGGER IF EXISTS trg_recette_meme_restaurant ON public.recipes;
CREATE TRIGGER trg_recette_meme_restaurant
  BEFORE INSERT OR UPDATE OF tenant_id, ingredient_id, menu_item_id, variant_id, modifier_id
  ON public.recipes FOR EACH ROW EXECUTE FUNCTION public.enforce_recipe_same_tenant();

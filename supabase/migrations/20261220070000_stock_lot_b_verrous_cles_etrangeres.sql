-- Stock, correctif du lot B (panel Opus du 20/12, controle concurrence).
--  F1 : destock_order verrouillait les ingredients en FOR UPDATE, qui bloque les
--       verrous KEY SHARE des cles etrangeres (set_recipe_tx, import_recipes_tx,
--       open_stock_count) : nouvel interblocage 40P01, deduction perdue.
--       Retour au verrou de l'UPDATE (FOR NO KEY UPDATE), pris dans l'ordre des
--       ingredients ; commit_stock_count passe aussi en FOR NO KEY UPDATE.
--  F2 : les plats (`menu_items`) a recalculer sont verrouilles une fois, par id,
--       apres les ingredients, dans les trois fonctions.
--  F3 : destock_order lit les fiches en une seule requete (un instantane).
--  F4 : restock_order lit la part servie dans le meme instantane que le deduit.
--  LOW-1 : l'exemption M1 du declencheur exige une marque de transaction posee
--       par restock_order, plus seulement la forme de la ligne.
-- Aucune donnee n'est reecrite. Retour arriere : rejouer les corps de
-- 20261219030000 (fichier ~/attabl-retour-arriere-... pour revenir avant le lot B).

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
    SELECT r.ingredient_id, r.quantity_needed * oi.quantity AS required
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.recipes r
      ON r.menu_item_id = oi.menu_item_id AND r.tenant_id = p_tenant_id
    WHERE oi.order_id = p_order_id
      AND o.tenant_id = p_tenant_id
    ORDER BY r.ingredient_id, oi.id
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
  -- ingredients: deux ventes ne se croisent plus sur `menu_items`.
  PERFORM 1
    FROM public.menu_items mi
   WHERE mi.tenant_id = p_tenant_id
     AND mi.id IN (
       SELECT r.menu_item_id FROM public.recipes r
        WHERE r.tenant_id = p_tenant_id
          AND r.ingredient_id IN (SELECT sm.ingredient_id FROM public.stock_movements sm
                WHERE sm.reference_id = v_ref AND sm.tenant_id = p_tenant_id
                  AND sm.movement_type = 'order_destock'))
   ORDER BY mi.id
     FOR NO KEY UPDATE OF mi;

  -- La disponibilite est recalculee APRES la boucle, jamais dedans.
  -- ORDRE DE VERROUS: tous les chemins stock prennent d'abord les lignes
  -- `ingredients`, puis `menu_items`. Appeler sync dans la boucle gardait un
  -- verrou sur `menu_items` pendant qu'on allait verrouiller l'ingredient
  -- suivant, ce qui fermait un cycle avec une reception de marchandise
  -- (`adjust_ingredient_stock_tx`, qui verrouille l'ingredient puis les plats):
  -- deadlock 40P01, et ce declencheur tourne sur le chemin chaud de la prise de
  -- commande. En sortant d'ici, l'ordre est le meme partout.
  -- Deux destockages concurrents ne se croisent plus sur deux ingredients:
  -- voir le verrou ordonne D2 avant la boucle.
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
  v_served boolean;
  v_loss numeric;
  v_back numeric;
BEGIN
  -- B123: verrou par commande, comme destock_order. Deux annulations
  -- simultanees lisaient toutes deux "pas encore de order_restock" avant que
  -- la premiere ne valide, et la seconde recreditait une deuxieme fois. Avec
  -- le verrou, la seconde attend la fin de la premiere puis voit ses lignes.
  PERFORM pg_advisory_xact_lock(hashtext('restock_order:' || p_order_id::text));

  -- C.9 : la reference lisible d'une commande est son kitchen_id, plus son id.
  SELECT o.kitchen_id, o.served_at IS NOT NULL INTO v_ref, v_served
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
      SELECT r.ingredient_id, SUM(r.quantity_needed * oi.quantity) AS served_qty
      FROM public.order_items oi
      JOIN public.recipes r
        ON r.menu_item_id = oi.menu_item_id AND r.tenant_id = p_tenant_id
      WHERE oi.order_id = p_order_id
        AND oi.tenant_id = p_tenant_id
        AND oi.item_status = 'served'
      GROUP BY r.ingredient_id
    )
    SELECT d.ingredient_id, d.net_destocked, COALESCE(s.served_qty, 0) AS served_qty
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
    -- vente). Un ingredient retire de la fiche entre la vente et l'annulation
    -- revient donc en stock au lieu d'etre une perte. Cas rare, et l'ecart
    -- reste visible au registre (vente sans perte correspondante).
    v_loss := CASE
      WHEN v_served THEN ABS(v_mov.net_destocked)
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

CREATE OR REPLACE FUNCTION "public"."commit_stock_count"("p_tenant_id" "uuid", "p_count_id" "uuid", "p_committed_by" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_status text;
  v_line RECORD;
  v_before NUMERIC(10,3);
  v_after NUMERIC(10,3);
  v_delta NUMERIC(10,3);
  v_n INT := 0;
  v_author uuid := CASE WHEN auth.role() = 'service_role' THEN p_committed_by ELSE auth.uid() END;
BEGIN
  PERFORM public.assert_inventory_edit(p_tenant_id);

  SELECT status INTO v_status FROM public.stock_counts
    WHERE id = p_count_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'COUNT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_status <> 'open' THEN
    RAISE EXCEPTION 'COUNT_ALREADY_CLOSED' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN
    SELECT scl.ingredient_id, scl.counted_qty, scl.theoretical_qty
    FROM public.stock_count_lines scl
    WHERE scl.count_id = p_count_id AND scl.tenant_id = p_tenant_id
      AND scl.counted_qty IS NOT NULL
    -- D2 (lot B): meme ordre de verrous que les ventes (par id ingredient).
    ORDER BY scl.ingredient_id
  LOOP
    SELECT current_stock INTO v_before FROM public.ingredients
      WHERE id = v_line.ingredient_id AND tenant_id = p_tenant_id
      FOR NO KEY UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF;

    -- Constat 6: l'ecart est celui de l'ecran (compte - theorique fige a
    -- l'ouverture), applique au stock COURANT: les ventes, receptions et
    -- pertes enregistrees pendant le comptage sont conservees.
    v_delta := v_line.counted_qty - v_line.theoretical_qty;
    IF v_delta = 0 THEN CONTINUE; END IF;
    v_after := v_before + v_delta;

    UPDATE public.ingredients SET current_stock = v_after, updated_at = now()
      WHERE id = v_line.ingredient_id AND tenant_id = p_tenant_id;

    INSERT INTO public.stock_movements
      (tenant_id, ingredient_id, movement_type, quantity, reference_id, notes, created_by)
    VALUES
      (p_tenant_id, v_line.ingredient_id, 'physical_count', v_after - v_before, p_count_id,
       'Inventaire physique', v_author);

    v_n := v_n + 1;
  END LOOP;

  -- Meme raison que dans destock_order: les verrous `menu_items` sont pris une
  -- fois toutes les lignes `ingredients` verrouillees, jamais entre deux.
  PERFORM 1
    FROM public.menu_items mi
   WHERE mi.tenant_id = p_tenant_id
     AND mi.id IN (
       SELECT r.menu_item_id FROM public.recipes r
        WHERE r.tenant_id = p_tenant_id
          AND r.ingredient_id IN (SELECT sm.ingredient_id FROM public.stock_movements sm
                WHERE sm.reference_id = p_count_id AND sm.tenant_id = p_tenant_id
                  AND sm.movement_type = 'physical_count'))
   ORDER BY mi.id
     FOR NO KEY UPDATE OF mi;
  FOR v_line IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS delta
    FROM public.stock_movements sm
    WHERE sm.reference_id = p_count_id
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'physical_count'
    GROUP BY sm.ingredient_id
    ORDER BY sm.ingredient_id
  LOOP
    SELECT current_stock INTO v_before
    FROM public.ingredients
    WHERE id = v_line.ingredient_id AND tenant_id = p_tenant_id;
    PERFORM public.sync_menu_availability(
      p_tenant_id, v_line.ingredient_id, v_before - v_line.delta, v_before
    );
  END LOOP;

  UPDATE public.stock_counts
    SET status = 'committed', committed_at = now(), committed_by = v_author, updated_at = now()
    WHERE id = p_count_id AND tenant_id = p_tenant_id;

  RETURN v_n;
END;
$$;

-- M1 (revue Opus): en fin d'essai (plan effectif starter), la perte d'un plat
-- servi puis annule etait refusee par ce declencheur et faisait echouer toute
-- la remise en stock. Elle est exemptee comme les ventes et remises, mais
-- seulement si elle porte sur une commande SERVIE du meme restaurant.
CREATE OR REPLACE FUNCTION "public"."enforce_stock_movement_entitlement"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.movement_type IN ('order_destock', 'order_restock') THEN
    RETURN NEW;
  END IF;
  IF NEW.movement_type = 'loss'
     AND NEW.reason_code = 'prep_waste'
     -- LOW-1 (20/12): la forme de la ligne ne suffit plus, il faut aussi la
     -- marque posee par restock_order dans la meme transaction.
     AND current_setting('attabl.perte_plat_servi', true) = 'restock_order'
     AND NEW.reference_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.orders o
        WHERE o.tenant_id = NEW.tenant_id
          AND o.kitchen_id = NEW.reference_id
          AND (o.served_at IS NOT NULL OR EXISTS (
            SELECT 1 FROM public.order_items oi
             WHERE oi.order_id = o.id AND oi.item_status = 'served')))
  THEN
    RETURN NEW;
  END IF;
  IF public.tenant_effective_plan(NEW.tenant_id) NOT IN ('pro', 'business', 'enterprise') THEN
    RAISE EXCEPTION 'Inventory module requires the Pro plan or higher'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

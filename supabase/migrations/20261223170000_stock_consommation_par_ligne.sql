-- Stock : consommation enregistree par ligne de commande (lot "annulation d'une
-- seule ligne", ferme le defaut F5 du lot B, inscrit le 20/12).
--
-- Constat (F5) : a l'annulation d'une commande dont certaines lignes sont deja
-- servies, `restock_order` calculait la part mangee avec la fiche technique
-- ACTUELLE. Une fiche modifiee entre la vente et l'annulation (ingredient
-- retire, quantite changee) faisait revenir en stock une part mangee, ou
-- compter du non servi en perte.
--
-- Correction :
--  1. `stock_movements.order_item_id` (nullable, sans cle etrangere, comme
--     `order_items.variant_id` : le registre est immuable et ne doit jamais
--     etre reecrit par une suppression). Ecrit par `destock_order` pour chaque
--     mouvement de vente : on sait ce que chaque ligne a reellement consomme.
--  2. `restock_order` lit la part servie dans le REGISTRE (somme deduite pour
--     les lignes servies), plus dans la fiche actuelle. Une commande vendue
--     avant cette migration (mouvements sans ligne) garde l'ancien calcul :
--     le registre est immuable, rien n'est reecrit.
-- Limite restante, documentee : une ligne supprimee de la commande n'a plus
-- de statut ; sa consommation revient en stock comme non servie. Aucune
-- suppression de ligne n'existe dans l'application (verifie le 23/12).
--
-- Corps repris a l'identique des corps STOCKES en production (lus le 23/12,
-- egaux a 20261220120000_stock_lot_a_tailles_supplements.sql). Seules les
-- lignes marquees "F5" changent. Signatures et droits inchanges.

-- Revue Opus 23/12 (LOW): `stock_movements` est ecrit a chaque vente. Si un
-- lecteur long retient la table, l'ALTER echoue au bout de 5 s au lieu de
-- faire attendre la prise de commande derriere lui. A relancer simplement.
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS order_item_id uuid;
COMMENT ON COLUMN public.stock_movements.order_item_id IS
  'Ligne de commande consommee (mouvements order_destock depuis 20261223170000). Sans cle etrangere: registre immuable.';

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
    -- F5: la ligne de commande est gardee sur chaque mouvement de vente.
    SELECT b.ingredient_id, b.order_item_id, b.quantite AS required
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

      INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, created_by, order_item_id)
      VALUES (
        p_tenant_id, v_recipe.ingredient_id, 'order_destock',
        -v_required, v_ref, p_created_by, v_recipe.order_item_id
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
    ), servies AS (
      SELECT oi.id FROM public.order_items oi
       WHERE oi.order_id = p_order_id
         AND oi.tenant_id = p_tenant_id
         AND oi.item_status = 'served'
    ), ancienne AS (
      -- F5: une commande vendue avant 20261223170000 a des mouvements de vente
      -- sans ligne. Le registre est immuable: elle garde l'ancien calcul.
      SELECT EXISTS (
        SELECT 1 FROM public.stock_movements sm
         WHERE sm.reference_id = v_ref
           AND sm.tenant_id = p_tenant_id
           AND sm.movement_type = 'order_destock'
           AND sm.order_item_id IS NULL) AS oui
    ), s AS (
      -- F5: part servie lue dans le REGISTRE, ce que les lignes servies ont
      -- reellement consomme a la vente. Une fiche modifiee depuis ne change
      -- plus rien.
      SELECT sm.ingredient_id, -SUM(sm.quantity) AS served_qty
      FROM public.stock_movements sm
      WHERE NOT (SELECT oui FROM ancienne)
        AND sm.reference_id = v_ref
        AND sm.tenant_id = p_tenant_id
        AND sm.movement_type = 'order_destock'
        AND sm.order_item_id IN (SELECT id FROM servies)
      GROUP BY sm.ingredient_id
      UNION ALL
      -- Lot A: meme calcul que la deduction (taille et supplements compris).
      -- Seulement pour une commande vendue avant 20261223170000.
      SELECT b.ingredient_id, SUM(b.quantite) AS served_qty
      FROM private.besoins_lignes(p_tenant_id, ARRAY(
             SELECT oi.id FROM public.order_items oi
              WHERE oi.order_id = p_order_id
                AND oi.tenant_id = p_tenant_id
                AND oi.item_status = 'served')) b
      WHERE (SELECT oui FROM ancienne)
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
    -- F5 (23/12): la part servie vient du registre (consommation enregistree
    -- par ligne a la vente). L'ancienne limite (fiche ACTUELLE) ne vaut plus
    -- que pour une commande vendue avant 20261223170000.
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

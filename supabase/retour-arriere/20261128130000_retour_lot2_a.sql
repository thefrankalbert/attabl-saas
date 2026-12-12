-- Retour arriere de L2-A (20261128130000_lot2_a_lectures_argent_additif.sql).
--
-- QUAND. Tant que l'ancien code est servi (L2-A appliquee, code du lot 2 pas
-- encore deploye), ce fichier se joue seul. Si le code du lot 2 est deja servi,
-- revenir d'ABORD a l'ancien code (et, si L2-B est appliquee, jouer avant
-- supabase/retour-arriere/20261203120000_retour_lot2_b.sql) : le nouveau code lit les
-- vues de cuisine et `kitchen_id`, que ce fichier supprime.
--
-- CE QU'IL DEFAIT. Les fonctions reprennent leur corps d'avant (genere par
-- programme depuis une base du banc sans L2-A, 2026-11-28, pas recopie a la
-- main) ; `stock_movements.reference_id` et les cles de rappel reviennent sur
-- `orders.id` AVANT que `kitchen_id` soit supprimee ; puis vues, declencheurs,
-- colonnes, index et fonctions d'appui sont retires.
--
-- CE QU'IL NE DEFAIT PAS. La reprise des reglages (`reports.menu` recopie
-- depuis `reports.money`) : la cle est au catalogue depuis le lot 1 et aucune
-- garde d'avant L2-A ne la lit. La retirer effacerait aussi les reglages poses
-- a la main depuis.

BEGIN;

-- 0. Apres le lot C (20261213100000), le registre de stock est en ajout seul :
-- l'UPDATE de l'etape 1 serait refuse. Jouer d'abord
-- supabase/retour-arriere/20261213100000_stock_registre_lot_c.sql.
DO $lotc$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_registre_stock_immuable') THEN
    RAISE EXCEPTION 'Retour lot 2-A refuse apres le lot C : jouer d''abord supabase/retour-arriere/20261213100000_stock_registre_lot_c.sql';
  END IF;
END
$lotc$;

-- 1. Donnees : retour des references sur orders.id (tant que kitchen_id existe).
UPDATE public.stock_movements sm
   SET reference_id = o.id
  FROM public.orders o
 WHERE sm.reference_id = o.kitchen_id
   AND sm.tenant_id = o.tenant_id
   AND sm.movement_type IN ('order_destock', 'order_restock');

UPDATE public.reminders r
   SET subject_key = o.id::text || substr(r.subject_key, 37)
  FROM public.orders o
 WHERE r.rule IN ('order_ready_not_served', 'order_not_started')
   AND r.tenant_id = o.tenant_id
   AND left(r.subject_key, 36) = o.kitchen_id::text;

-- 2. Diffusion, vues, declencheurs.
DO $realtime$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "cuisine_ecoute_son_restaurant" ON realtime.messages';
  END IF;
END
$realtime$;
DROP TRIGGER IF EXISTS trg_diffuser_commande_cuisine ON public.orders;
DROP TRIGGER IF EXISTS trg_diffuser_ligne_cuisine ON public.order_items;
DROP FUNCTION IF EXISTS public.diffuser_commande_cuisine();
DROP TRIGGER IF EXISTS trg_orders_marque_caisse ON public.orders;
DROP FUNCTION IF EXISTS public.marquer_geste_caisse();
DROP VIEW IF EXISTS public.kitchen_order_items;
DROP VIEW IF EXISTS public.kitchen_orders;
DROP TRIGGER IF EXISTS trg_tenants_fuseau_valide ON public.tenants;
DROP TRIGGER IF EXISTS trg_tenants_journee_de_service ON public.tenants;
DROP FUNCTION IF EXISTS public.garder_journee_de_service();
DROP FUNCTION IF EXISTS private.valider_fuseau_restaurant();

-- 3. Fonctions : corps d'avant L2-A.
DROP TRIGGER IF EXISTS trg_order_items_tenant_id ON public.order_items;
CREATE OR REPLACE FUNCTION public.set_order_item_tenant_id()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.tenant_id IS NULL THEN
    SELECT o.tenant_id INTO NEW.tenant_id FROM public.orders o WHERE o.id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_top_items(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_limit integer DEFAULT 10)
 RETURNS TABLE(item_id uuid, item_name text, quantity_sold bigint, revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ BEGIN PERFORM public.assert_tenant_reports_ventes(p_tenant_id); RETURN QUERY SELECT * FROM public.get_top_items_brut(p_tenant_id, p_start_date, p_end_date, p_limit); END; $function$;

DROP FUNCTION IF EXISTS public.get_dish_margins(uuid, timestamptz, timestamptz);
CREATE OR REPLACE FUNCTION public.get_dish_margins(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone)
 RETURNS TABLE(item_id uuid, item_name text, quantity_sold bigint, revenue bigint, has_recipe boolean, cost_complete boolean, unit_cost numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);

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
  ventes AS (
    SELECT p.plat,
           MAX(p.item_name)::text AS nom,
           SUM(p.quantity)::bigint AS qte,
           SUM(p.brut - p.part)::bigint AS ca
      FROM parts p
     GROUP BY p.plat
  ),
  fiches AS (
    SELECT r.menu_item_id AS plat,
           SUM(r.quantity_needed * i.cost_per_unit) AS cout,
           bool_and(i.cost_per_unit > 0) AS complet
      FROM recipes r
      JOIN ingredients i ON i.id = r.ingredient_id AND i.tenant_id = r.tenant_id
     WHERE r.tenant_id = p_tenant_id
     GROUP BY r.menu_item_id
  )
  SELECT v.plat, v.nom, v.qte, v.ca,
         (f.plat IS NOT NULL),
         COALESCE(f.complet, false),
         f.cout
    FROM ventes v
    LEFT JOIN fiches f ON f.plat = v.plat
   ORDER BY v.ca DESC, v.nom ASC;
END;
$function$;
ALTER FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dish_margins(uuid, timestamptz, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_venue_top_items(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_limit integer DEFAULT 5)
 RETURNS TABLE(venue_id uuid, item_id uuid, item_name text, quantity_sold bigint, revenue bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);

  RETURN QUERY
  WITH ventes AS (
    SELECT ve.id AS espace,
           oi.menu_item_id AS plat,
           MAX(oi.item_name)::text AS nom,
           SUM(oi.quantity)::bigint AS qte,
           SUM(oi.quantity * oi.price_at_order)::bigint AS ca
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      -- Commandes anterieures a la migration (venue_id vide): zone de leur table.
      LEFT JOIN tables t ON o.venue_id IS NULL AND t.id = o.table_id AND t.tenant_id = o.tenant_id
      LEFT JOIN zones z ON z.id = t.zone_id AND z.tenant_id = o.tenant_id
      LEFT JOIN venues ve ON ve.id = COALESCE(o.venue_id, z.venue_id) AND ve.tenant_id = o.tenant_id
     WHERE o.tenant_id = p_tenant_id
       AND o.created_at >= p_start_date
       AND o.created_at <= p_end_date
       AND o.status != 'cancelled'
       AND o.payment_status IN ('paid', 'partial')
     GROUP BY ve.id, oi.menu_item_id
  ),
  classees AS (
    SELECT v.*, row_number() OVER (PARTITION BY v.espace ORDER BY v.qte DESC, v.ca DESC, v.nom ASC, v.plat ASC) AS rang
      FROM ventes v
  )
  SELECT c.espace, c.plat, c.nom, c.qte, c.ca
    FROM classees c
   WHERE c.rang <= LEAST(GREATEST(COALESCE(p_limit, 5), 1), 20)
   ORDER BY c.espace NULLS LAST, c.rang;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_stock_losses_report(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone)
 RETURNS TABLE(ingredient_id uuid, ingredient_name text, unit text, quantity numeric, cost_value numeric, movement_count bigint, main_reason text, cost_complete boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);

  RETURN QUERY
  WITH pertes AS (
    SELECT sm.ingredient_id AS ing, ABS(sm.quantity) AS qte, sm.reason_code AS motif
      FROM stock_movements sm
     WHERE sm.tenant_id = p_tenant_id
       AND sm.movement_type = 'loss'
       AND sm.created_at >= p_start_date
       AND sm.created_at <= p_end_date
  ),
  motifs AS (
    SELECT DISTINCT ON (x.ing) x.ing, x.motif
      FROM (SELECT ing, motif, SUM(qte) AS q FROM pertes GROUP BY ing, motif) x
     ORDER BY x.ing, x.q DESC, x.motif ASC NULLS LAST
  )
  SELECT i.id, i.name::text, i.unit::text,
         SUM(pe.qte),
         SUM(pe.qte * i.cost_per_unit),
         COUNT(*)::bigint,
         m.motif::text,
         (i.cost_per_unit > 0)
    FROM pertes pe
    JOIN ingredients i ON i.id = pe.ing AND i.tenant_id = p_tenant_id
    LEFT JOIN motifs m ON m.ing = pe.ing
   GROUP BY i.id, i.name, i.unit, i.cost_per_unit, m.motif
   ORDER BY 5 DESC, 2 ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.destock_order(p_order_id uuid, p_tenant_id uuid, p_created_by uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT := 0;
  v_item RECORD;
  v_recipe RECORD;
  v_new_stock NUMERIC(10,3);
  v_required NUMERIC(10,3);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('destock_order:' || p_order_id::text));

  IF EXISTS (
    SELECT 1 FROM public.stock_movements
    WHERE reference_id = p_order_id
      AND movement_type = 'order_destock'
  ) THEN
    RETURN 0;
  END IF;

  FOR v_item IN
    SELECT oi.menu_item_id, oi.quantity
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.order_id = p_order_id
      AND o.tenant_id = p_tenant_id
  LOOP
    FOR v_recipe IN
      SELECT r.ingredient_id, r.quantity_needed
      FROM public.recipes r
      WHERE r.menu_item_id = v_item.menu_item_id
        AND r.tenant_id = p_tenant_id
    LOOP
      v_required := v_recipe.quantity_needed * v_item.quantity;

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
        -v_required, p_order_id, p_created_by
      );

      v_count := v_count + 1;
    END LOOP;
  END LOOP;

  -- La disponibilite est recalculee APRES la boucle, jamais dedans.
  -- ORDRE DE VERROUS: tous les chemins stock prennent d'abord les lignes
  -- `ingredients`, puis `menu_items`. Appeler sync dans la boucle gardait un
  -- verrou sur `menu_items` pendant qu'on allait verrouiller l'ingredient
  -- suivant, ce qui fermait un cycle avec une reception de marchandise
  -- (`adjust_ingredient_stock_tx`, qui verrouille l'ingredient puis les plats):
  -- deadlock 40P01, et ce declencheur tourne sur le chemin chaud de la prise de
  -- commande. En sortant d'ici, l'ordre est le meme partout.
  -- (Reste inchange et hors sujet ici: deux destockages concurrents peuvent
  -- encore se croiser sur deux ingredients, la boucle de recette n'ayant pas
  -- d'ordre garanti.)
  FOR v_recipe IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS delta
    FROM public.stock_movements sm
    WHERE sm.reference_id = p_order_id
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'order_destock'
    GROUP BY sm.ingredient_id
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
$function$;

CREATE OR REPLACE FUNCTION public.restock_order(p_order_id uuid, p_tenant_id uuid, p_created_by uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT := 0;
  v_mov RECORD;
  v_new_stock NUMERIC(10,3);
  -- Ingredients effectivement recredites par CET appel, pour ne recalculer la
  -- disponibilite qu'apres la boucle (voir la note d'ordre de verrous).
  v_ids uuid[] := '{}';
  v_deltas numeric[] := '{}';
  v_i INT;
BEGIN
  -- B123: verrou par commande, comme destock_order. Deux annulations
  -- simultanees lisaient toutes deux "pas encore de order_restock" avant que
  -- la premiere ne valide, et la seconde recreditait une deuxieme fois. Avec
  -- le verrou, la seconde attend la fin de la premiere puis voit ses lignes.
  PERFORM pg_advisory_xact_lock(hashtext('restock_order:' || p_order_id::text));

  FOR v_mov IN
    SELECT sm.ingredient_id, SUM(sm.quantity) AS net_destocked
    FROM public.stock_movements sm
    WHERE sm.reference_id = p_order_id
      AND sm.tenant_id = p_tenant_id
      AND sm.movement_type = 'order_destock'
    GROUP BY sm.ingredient_id
    HAVING SUM(sm.quantity) < 0
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.stock_movements r
      WHERE r.reference_id = p_order_id
        AND r.tenant_id = p_tenant_id
        AND r.movement_type = 'order_restock'
        AND r.ingredient_id = v_mov.ingredient_id
    ) THEN
      CONTINUE;
    END IF;

    UPDATE public.ingredients
    SET current_stock = current_stock + ABS(v_mov.net_destocked)
    WHERE id = v_mov.ingredient_id
      AND tenant_id = p_tenant_id
    RETURNING current_stock INTO v_new_stock;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id, notes, created_by)
    VALUES (
      p_tenant_id, v_mov.ingredient_id, 'order_restock',
      ABS(v_mov.net_destocked), p_order_id, 'Annulation / remboursement commande', p_created_by
    );

    v_ids := v_ids || v_mov.ingredient_id;
    v_deltas := v_deltas || ABS(v_mov.net_destocked);
    v_count := v_count + 1;
  END LOOP;

  -- Meme raison que dans destock_order: `menu_items` apres `ingredients`,
  -- jamais entre deux. Les deltas sont accumules plutot que relus depuis le
  -- ledger, pour ne traiter QUE les ingredients recredites par cet appel (un
  -- restockage partiel anterieur ne doit pas etre rejoue comme une transition).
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
$function$;

CREATE OR REPLACE FUNCTION public.get_stock_movements_page(p_tenant_id uuid, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, tenant_id uuid, ingredient_id uuid, movement_type text, quantity numeric, reference_id uuid, notes text, reason_code text, created_by uuid, supplier_id uuid, created_at timestamp with time zone, ingredient_name text, ingredient_unit text, supplier_name text, author_name text, order_number text, total_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_inventory_view(p_tenant_id);
  RETURN QUERY
  SELECT
    sm.id, sm.tenant_id, sm.ingredient_id, sm.movement_type, sm.quantity,
    sm.reference_id, sm.notes, sm.reason_code, sm.created_by, sm.supplier_id, sm.created_at,
    (SELECT i.name FROM public.ingredients i WHERE i.id = sm.ingredient_id) AS ingredient_name,
    (SELECT i.unit FROM public.ingredients i WHERE i.id = sm.ingredient_id) AS ingredient_unit,
    (SELECT s.name FROM public.suppliers s WHERE s.id = sm.supplier_id) AS supplier_name,
    (SELECT au.full_name FROM public.admin_users au
       WHERE au.user_id = sm.created_by AND au.tenant_id = sm.tenant_id
       LIMIT 1) AS author_name,
    -- Tenant-scope la jointure: reference_id seul pourrait designer la commande
    -- d'un autre restaurant si un uuid etait devine.
    CASE WHEN sm.movement_type IN ('order_destock', 'order_restock') THEN
      (SELECT o.order_number FROM public.orders o
         WHERE o.id = sm.reference_id AND o.tenant_id = sm.tenant_id)
    END AS order_number,
    COUNT(*) OVER() AS total_count
  FROM public.stock_movements sm
  WHERE sm.tenant_id = p_tenant_id
  ORDER BY sm.created_at DESC, sm.id DESC
  LIMIT GREATEST(COALESCE(p_limit, 200), 0)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$function$;

CREATE TRIGGER trg_order_items_tenant_id BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.set_order_item_tenant_id();

DROP FUNCTION IF EXISTS public.get_my_sales(uuid, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.assert_tenant_reports_menu(uuid);
DROP FUNCTION IF EXISTS public.assert_tenant_business_reports_menu(uuid);
-- Series par jour : corps d'avant L2-A (calendrier), generes par programme
-- depuis une base du banc (pg_get_functiondef, 2026-11-29).
CREATE OR REPLACE FUNCTION public.get_daily_revenue_brut(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_timezone text DEFAULT 'UTC'::text)
 RETURNS TABLE(day date, revenue numeric, order_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  RETURN QUERY
  SELECT (p.created_at AT TIME ZONE p_timezone)::date AS day,
    COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)::NUMERIC AS revenue,
    COUNT(DISTINCT p.order_id) FILTER (WHERE p.status = 'completed')::BIGINT AS order_count
  FROM payments p
  WHERE p.tenant_id = p_tenant_id AND p.created_at >= p_start_date AND p.created_at <= p_end_date
  GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_sales_heatmap(p_tenant_id uuid, p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_timezone text)
 RETURNS TABLE(day_of_week integer, hour_of_day integer, revenue bigint, order_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);

  RETURN QUERY
  WITH registre AS (
    SELECT EXTRACT(isodow FROM (p.created_at AT TIME ZONE p_timezone))::integer AS jour,
           EXTRACT(hour FROM (p.created_at AT TIME ZONE p_timezone))::integer AS heure,
           p.order_id,
           p.status,
           p.amount,
           p.created_at,
           p.id
      FROM payments p
     WHERE p.tenant_id = p_tenant_id
       AND p.created_at >= p_start_date
       AND p.created_at <= p_end_date
  ),
  argent AS (
    SELECT r.jour, r.heure,
           SUM(CASE WHEN r.status = 'refunded' THEN -r.amount ELSE r.amount END)::bigint AS ca
      FROM registre r
     GROUP BY r.jour, r.heure
  ),
  premiers AS (
    SELECT DISTINCT ON (r.order_id) r.jour, r.heure
      FROM registre r
     WHERE r.status = 'completed'
     ORDER BY r.order_id, r.created_at, r.id
  ),
  commandes AS (
    SELECT pr.jour, pr.heure, COUNT(*)::bigint AS nb
      FROM premiers pr
     GROUP BY pr.jour, pr.heure
  )
  SELECT a.jour, a.heure, a.ca, COALESCE(c.nb, 0)::bigint
    FROM argent a
    LEFT JOIN commandes c ON c.jour = a.jour AND c.heure = a.heure
   ORDER BY 1, 2;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_period_comparison(p_tenant_id uuid, p_mode text, p_timezone text)
 RETURNS TABLE(period text, start_at timestamp with time zone, end_at timestamp with time zone, revenue bigint, order_count bigint, avg_basket bigint, tips bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_local_now timestamp;
  v_cur_start timestamp;
  v_prev_start timestamp;
  v_prev_end timestamp;
  v_step interval;
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  IF p_mode NOT IN ('week', 'month') THEN
    RAISE EXCEPTION 'Unknown comparison mode: %', p_mode USING ERRCODE = '22023';
  END IF;

  v_step := CASE p_mode WHEN 'week' THEN interval '1 week' ELSE interval '1 month' END;
  v_local_now := now() AT TIME ZONE p_timezone;
  v_cur_start := date_trunc(p_mode, v_local_now);
  v_prev_start := v_cur_start - v_step;
  -- Meme duree ecoulee, sans deborder sur la periode en cours (un 31 contre un
  -- mois precedent de 30 jours s'arrete a la fin de ce mois).
  v_prev_end := LEAST(v_prev_start + (v_local_now - v_cur_start), v_cur_start - interval '1 microsecond');

  RETURN QUERY
  SELECT b.p, b.s, b.e,
         s.total_revenue::bigint,
         s.total_orders::bigint,
         ROUND(s.avg_basket)::bigint,
         s.total_tips::bigint
    FROM (VALUES
            ('current'::text, v_cur_start AT TIME ZONE p_timezone, now()),
            ('previous'::text, v_prev_start AT TIME ZONE p_timezone, v_prev_end AT TIME ZONE p_timezone)
         ) AS b(p, s, e)
   CROSS JOIN LATERAL public.get_order_summary(p_tenant_id, b.s, b.e) s;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reminder_coach_slots(p_tenant_id uuid, p_since timestamp with time zone, p_until timestamp with time zone, p_tz text)
 RETURNS TABLE(dow integer, hour integer, orders bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT extract(dow FROM o.created_at AT TIME ZONE p_tz)::integer,
         extract(hour FROM o.created_at AT TIME ZONE p_tz)::integer,
         count(*)
  FROM public.orders o
  WHERE o.tenant_id = p_tenant_id
    AND o.status <> 'cancelled'
    AND o.created_at >= p_since
    AND o.created_at < p_until
  GROUP BY 1, 2;
$function$;
DROP FUNCTION IF EXISTS private.jour_de_service(text, integer, timestamptz);

DROP FUNCTION IF EXISTS public.get_service_day_start(uuid);
DROP FUNCTION IF EXISTS public.reprendre_cles_rappels(timestamptz);
DROP FUNCTION IF EXISTS public.get_restaurant_day_start(uuid);
DROP FUNCTION IF EXISTS private.fin_journee_service(uuid, timestamptz);
DROP FUNCTION IF EXISTS private.debut_journee_service(uuid, timestamptz);
DROP FUNCTION IF EXISTS private.journee_caisse_min();
DROP FUNCTION IF EXISTS private.journees_caisse();
DROP FUNCTION IF EXISTS private.mes_tables_servies();
DROP FUNCTION IF EXISTS private.mes_lignes_membre();
DROP FUNCTION IF EXISTS private.tenants_salle();
DROP FUNCTION IF EXISTS private.tenants_caisse();
DROP FUNCTION IF EXISTS private.tenants_lecture_argent();
DROP FUNCTION IF EXISTS private.montants_visibles(uuid);
DROP FUNCTION IF EXISTS private.sans_prix(jsonb);

-- 4. Index et colonnes.
DROP INDEX IF EXISTS public.idx_orders_non_soldees;
DROP INDEX IF EXISTS public.idx_orders_tenant_paid;
DROP INDEX IF EXISTS public.idx_orders_tenant_caisse;
DROP INDEX IF EXISTS public.idx_order_items_order_kitchen;
DROP INDEX IF EXISTS public.uq_orders_kitchen_id;
ALTER TABLE public.order_items DROP COLUMN IF EXISTS order_kitchen_id;
ALTER TABLE public.orders DROP COLUMN IF EXISTS kitchen_id;
ALTER TABLE public.orders DROP COLUMN IF EXISTS caisse_at;
ALTER TABLE public.tenants DROP COLUMN IF EXISTS service_day_start_hour;
ALTER TABLE public.tenants DROP COLUMN IF EXISTS timezone;

COMMIT;

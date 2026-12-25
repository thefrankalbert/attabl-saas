-- Rapports de ventes : options payantes et ticket moyen (D9 et D10 du controle de
-- la caisse du 2026-12-24).
-- D9 : les ventes par plat, par categorie, par espace et les marges oubliaient le
-- prix des options (`price_at_order` ne les contient jamais).
-- D10 : une note entierement remboursee ajoutait 0 au montant et 1 au nombre de
-- notes ; le ticket moyen baissait sans raison.
-- Fonctions seules : ni table, ni ligne, ni signature, ni droit existant modifies.
-- Le chiffre d'affaires ne change pas.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION "private"."montant_ligne"("p_quantite" integer, "p_prix" bigint, "p_options" "jsonb", "p_devise" "text") RETURNS bigint
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  -- Meme formule que create_order_with_items : quantite x (prix + options).
  -- Prix de la ligne en unites mineures, prix des options en unites majeures.
  -- Une option sans prix numerique vaut 0 : un rapport ne tombe jamais.
  SELECT p_quantite * (p_prix + CASE
    WHEN p_options IS NULL OR jsonb_typeof(p_options) <> 'array' OR p_options = '[]'::jsonb THEN 0
    ELSE (SELECT round(coalesce(sum(CASE WHEN jsonb_typeof(m -> 'price') = 'number'
                                         THEN (m ->> 'price')::numeric ELSE 0 END), 0)
                       * CASE WHEN p_devise IN ('EUR', 'USD') THEN 100 ELSE 1 END)::bigint
            FROM jsonb_array_elements(p_options) m)
  END);
$$;

REVOKE ALL ON FUNCTION "private"."montant_ligne"(integer, bigint, "jsonb", "text") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "private"."montant_ligne"(integer, bigint, "jsonb", "text") TO "service_role";

CREATE OR REPLACE FUNCTION "public"."get_top_items_brut"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone, "p_limit" integer DEFAULT 10) RETURNS TABLE("item_id" "uuid", "item_name" "text", "quantity_sold" bigint, "revenue" numeric)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  RETURN QUERY
  SELECT oi.menu_item_id AS item_id, MAX(oi.item_name)::TEXT AS item_name,
    SUM(oi.quantity)::BIGINT AS quantity_sold,
    SUM(private.montant_ligne(oi.quantity, oi.price_at_order, oi.modifiers, COALESCE(o.display_currency, tn.currency)))::NUMERIC AS revenue
  FROM order_items oi JOIN orders o ON o.id = oi.order_id
    JOIN tenants tn ON tn.id = o.tenant_id
  WHERE o.tenant_id = p_tenant_id AND o.created_at >= p_start_date AND o.created_at <= p_end_date
    AND o.status != 'cancelled' AND o.payment_status IN ('paid', 'partial')
  GROUP BY oi.menu_item_id ORDER BY quantity_sold DESC LIMIT p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_category_breakdown_brut"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone) RETURNS TABLE("category" "text", "revenue" numeric)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  RETURN QUERY
  SELECT
    c.name::TEXT AS category,
    SUM(private.montant_ligne(oi.quantity, oi.price_at_order, oi.modifiers, COALESCE(o.display_currency, tn.currency)))::NUMERIC AS revenue
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  JOIN tenants tn ON tn.id = o.tenant_id
  JOIN menu_items mi ON mi.id = oi.menu_item_id
  JOIN categories c ON c.id = mi.category_id
  WHERE o.tenant_id = p_tenant_id
    AND o.created_at >= p_start_date
    AND o.created_at <= p_end_date
    AND o.status != 'cancelled'
    AND o.payment_status IN ('paid', 'partial')
  GROUP BY c.name
  ORDER BY revenue DESC;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_venue_top_items"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone, "p_limit" integer DEFAULT 5) RETURNS TABLE("venue_id" "uuid", "item_id" "uuid", "item_name" "text", "quantity_sold" bigint, "revenue" bigint)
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
  WITH ventes AS (
    SELECT ve.id AS espace,
           oi.menu_item_id AS plat,
           MAX(oi.item_name)::text AS nom,
           SUM(oi.quantity)::bigint AS qte,
           SUM(private.montant_ligne(oi.quantity, oi.price_at_order, oi.modifiers, COALESCE(o.display_currency, tn.currency)))::bigint AS ca
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN tenants tn ON tn.id = o.tenant_id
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
  SELECT c.espace, c.plat, c.nom, c.qte, CASE WHEN v_montants THEN c.ca END
    FROM classees c
   WHERE c.rang <= LEAST(GREATEST(COALESCE(p_limit, 5), 1), 20)
   ORDER BY c.espace NULLS LAST, c.rang;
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
           m.montant::numeric AS brut,
           COALESCE(o.discount_amount, 0)::numeric AS remise,
           SUM(m.montant) OVER (PARTITION BY oi.order_id)::numeric AS total_lignes
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN tenants tn ON tn.id = o.tenant_id
     CROSS JOIN LATERAL (SELECT private.montant_ligne(oi.quantity, oi.price_at_order, oi.modifiers, COALESCE(o.display_currency, tn.currency)) AS montant) m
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

CREATE OR REPLACE FUNCTION "public"."get_order_summary_brut"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone) RETURNS TABLE("total_revenue" numeric, "total_orders" bigint, "avg_basket" numeric, "total_tax" numeric, "total_service_charge" numeric, "total_discounts" numeric, "total_tips" numeric)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_revenue NUMERIC;
  v_orders BIGINT;
  v_tips NUMERIC;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  -- Une commande compte si son net sur la periode est positif : une note
  -- entierement remboursee, ou reglee a 0, n'est pas un ticket (constat D10).
  SELECT COALESCE(SUM(n.net), 0), COUNT(*) FILTER (WHERE n.net > 0)
    INTO v_revenue, v_orders
  FROM (
    SELECT SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net
    FROM payments p
    WHERE p.tenant_id = p_tenant_id AND p.created_at >= p_start_date AND p.created_at <= p_end_date
    GROUP BY p.order_id
  ) n;

  -- Pourboires ENCAISSES sur la periode: commandes reglees (ou reglees puis
  -- remboursees en partie, statut 'partial') dont l'encaissement tombe dans la
  -- periode. Un offert ('comp') et une annulation n'en ont pas.
  SELECT COALESCE(SUM(o.tip_amount), 0)
    INTO v_tips
  FROM orders o
  WHERE o.tenant_id = p_tenant_id AND o.paid_at >= p_start_date AND o.paid_at <= p_end_date
    AND o.status != 'cancelled' AND o.payment_status IN ('paid', 'partial');

  RETURN QUERY
  SELECT v_revenue::NUMERIC AS total_revenue,
    v_orders::BIGINT AS total_orders,
    CASE WHEN v_orders > 0 THEN ROUND(v_revenue / v_orders, 2) ELSE 0 END::NUMERIC AS avg_basket,
    COALESCE(SUM(o.tax_amount), 0)::NUMERIC AS total_tax,
    COALESCE(SUM(o.service_charge_amount), 0)::NUMERIC AS total_service_charge,
    COALESCE(SUM(o.discount_amount), 0)::NUMERIC AS total_discounts,
    v_tips::NUMERIC AS total_tips
  FROM orders o
  WHERE o.tenant_id = p_tenant_id AND o.created_at >= p_start_date AND o.created_at <= p_end_date
    AND o.status != 'cancelled' AND o.payment_status IN ('paid', 'partial');
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_venue_report"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone) RETURNS TABLE("venue_id" "uuid", "venue_name" "text", "revenue" bigint, "order_count" bigint, "avg_basket" bigint)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  PERFORM public.assert_tenant_business_reports(p_tenant_id);

  RETURN QUERY
  WITH registre AS (
    SELECT ve.id AS espace,
           p.order_id,
           p.status,
           p.amount
      FROM payments p
      JOIN orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
      -- Commandes anterieures a la migration (venue_id vide): zone de leur table.
      LEFT JOIN tables t ON o.venue_id IS NULL AND t.id = o.table_id AND t.tenant_id = o.tenant_id
      LEFT JOIN zones z ON z.id = t.zone_id AND z.tenant_id = o.tenant_id
      LEFT JOIN venues ve ON ve.id = COALESCE(o.venue_id, z.venue_id) AND ve.tenant_id = o.tenant_id
     WHERE p.tenant_id = p_tenant_id
       AND p.created_at >= p_start_date
       AND p.created_at <= p_end_date
  ),
  par_commande AS (
    SELECT r.espace,
           SUM(CASE WHEN r.status = 'refunded' THEN -r.amount ELSE r.amount END) AS net
      FROM registre r
     GROUP BY r.espace, r.order_id
  ),
  par_espace AS (
    SELECT c.espace,
           SUM(c.net)::bigint AS ca,
           (COUNT(*) FILTER (WHERE c.net > 0))::bigint AS nb
      FROM par_commande c
     GROUP BY c.espace
  ),
  lignes AS (
    SELECT v.id AS l_id, v.name::text AS l_nom, COALESCE(a.ca, 0)::bigint AS l_ca, COALESCE(a.nb, 0)::bigint AS l_nb
      FROM venues v
      LEFT JOIN par_espace a ON a.espace = v.id
     WHERE v.tenant_id = p_tenant_id
       AND (v.is_active OR a.espace IS NOT NULL)
    UNION ALL
    SELECT NULL::uuid, NULL::text, a.ca, a.nb
      FROM par_espace a
     WHERE a.espace IS NULL
  )
  SELECT l.l_id,
         l.l_nom,
         l.l_ca,
         l.l_nb,
         CASE WHEN l.l_nb > 0 THEN ROUND(l.l_ca::numeric / l.l_nb)::bigint ELSE 0::bigint END
    FROM lignes l
   ORDER BY l.l_ca DESC, l.l_nom ASC NULLS LAST, l.l_id ASC NULLS LAST;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_server_performance_brut"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone) RETURNS TABLE("server_id" "uuid", "server_name" "text", "orders" bigint, "revenue" numeric, "tips" numeric)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  RETURN QUERY
  WITH par_commande AS (
    SELECT
      o.server_id AS sid,
      SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net
    FROM payments p
    JOIN orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
    WHERE p.tenant_id = p_tenant_id
      AND p.created_at >= p_start_date
      AND p.created_at <= p_end_date
      AND o.server_id IS NOT NULL
    GROUP BY o.server_id, o.id
  ),
  encaisse AS (
    SELECT c.sid, COUNT(*) FILTER (WHERE c.net > 0)::BIGINT AS nb, SUM(c.net)::NUMERIC AS ca
    FROM par_commande c
    GROUP BY c.sid
  ),
  pourboires AS (
    -- Meme regle que get_order_summary.total_tips.
    SELECT o.server_id AS sid, SUM(o.tip_amount)::NUMERIC AS pb
    FROM orders o
    WHERE o.tenant_id = p_tenant_id
      AND o.paid_at >= p_start_date
      AND o.paid_at <= p_end_date
      AND o.server_id IS NOT NULL
      AND o.status != 'cancelled'
      AND o.payment_status IN ('paid', 'partial')
    GROUP BY o.server_id
  )
  -- FULL JOIN: un serveur dont le pourboire est encaisse dans la periode sans
  -- ligne au registre dans cette meme periode (bornes) garde son pourboire.
  SELECT
    COALESCE(e.sid, pb.sid) AS server_id,
    COALESCE(au.full_name, COALESCE(e.sid, pb.sid)::TEXT)::TEXT AS server_name,
    COALESCE(e.nb, 0)::BIGINT AS orders,
    COALESCE(e.ca, 0)::NUMERIC AS revenue,
    COALESCE(pb.pb, 0)::NUMERIC AS tips
  FROM encaisse e
  FULL JOIN pourboires pb ON pb.sid = e.sid
  LEFT JOIN admin_users au ON au.id = COALESCE(e.sid, pb.sid)
  ORDER BY COALESCE(e.nb, 0) DESC;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."get_daily_revenue_brut"("p_tenant_id" "uuid", "p_start_date" timestamp with time zone, "p_end_date" timestamp with time zone, "p_timezone" "text" DEFAULT 'UTC'::"text") RETURNS TABLE("day" "date", "revenue" numeric, "order_count" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_tz text;
  v_heure integer;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  PERFORM public.assert_valid_timezone(p_timezone);
  -- Le jour d'une barre est la journee de SERVICE du restaurant (son fuseau,
  -- son heure de bascule), pas le jour du calendrier de p_timezone, qui reste
  -- accepte pour ne pas changer la signature.
  SELECT t.timezone, t.service_day_start_hour INTO v_tz, v_heure
    FROM public.tenants t WHERE t.id = p_tenant_id;
  RETURN QUERY
  SELECT n.jour, COALESCE(SUM(n.net), 0)::NUMERIC, COUNT(*) FILTER (WHERE n.net > 0)::BIGINT
  FROM (
    SELECT private.jour_de_service(v_tz, v_heure, p.created_at) AS jour,
      SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net
    FROM payments p
    WHERE p.tenant_id = p_tenant_id AND p.created_at >= p_start_date AND p.created_at <= p_end_date
    GROUP BY 1, p.order_id
  ) n
  GROUP BY n.jour ORDER BY n.jour ASC;
END;
$$;

COMMIT;

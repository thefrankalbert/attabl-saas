-- Lot "commandes et argent" (audit 2026-12-03, constat 3.10 et decision D5),
-- etape 5 : ADDITIVE, a appliquer AVANT le code.
--
-- POURQUOI.
--   - Le numero de commande etait demande par le serveur applicatif AVANT la
--     transaction de creation (`next_order_number` puis `create_order_with_items`) :
--     un echec de creation laissait un trou, et un echec de numerotation donnait
--     un numero "CMD-HS-..." hors sequence.
--   - `next_order_number` comptait par jour UTC : au Cameroun, Tchad, Gabon,
--     Congo (UTC+1), les commandes entre minuit et 1 h portaient la date de la
--     veille, et le compteur ignorait la journee de service du lot 2.
--   - D5 : une commande convive peut naitre "a valider".
--
-- CE QUE FAIT CE FICHIER.
--   1. `next_order_number` : jour = journee de service du restaurant (fuseau et
--      heure de debut, `private.debut_journee_service`). Le compteur
--      (tenant, jour) ne fait que croitre : aucun numero ne peut se repeter au
--      changement de regle.
--   2. `create_order_with_items` : nouveau dernier parametre
--      `p_awaiting_validation` (defaut false) et numero attribue dans la
--      transaction quand `p_order_number` est NULL. L'ancienne signature est
--      supprimee dans la meme transaction (sinon PostgREST repondrait PGRST203,
--      appel ambigu). Un appel de l'ancien code, qui fournit son numero et ne
--      connait pas le nouveau parametre, se resout sur la nouvelle signature.
--   3. `destock_order` : recree a l'identique du corps stocke (schema.sql) avec
--      une garde : sous le verrou consultatif, la ligne de commande est lue
--      `FOR SHARE` et une commande annulee rend 0 sans rien deduire. Une
--      annulation concurrente attend donc la fin du destockage. Droits
--      inchanges (CREATE OR REPLACE les conserve).
--
-- Retour arriere : recreer la fonction de schema.sql (21 parametres), le
-- corps precedent de next_order_number (jour UTC) et le corps de destock_order
-- de schema.sql (sans la garde).

BEGIN;

CREATE OR REPLACE FUNCTION public.next_order_number(p_tenant_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $function$
declare
  v_jour date;
  v_seq integer;
begin
  -- Date LOCALE de la journee de service en cours. Restaurant inconnu ou
  -- supprime : pas de numero.
  select (private.debut_journee_service(t.id, now()) at time zone t.timezone)::date
    into v_jour
    from public.tenants t
   where t.id = p_tenant_id and t.deleted_at is null;
  if v_jour is null then
    raise exception 'Restaurant inconnu' using errcode = 'foreign_key_violation';
  end if;

  insert into public.order_number_counters (tenant_id, jour, dernier)
  values (p_tenant_id, v_jour, 1)
      on conflict (tenant_id, jour)
      do update set dernier = public.order_number_counters.dernier + 1
   returning dernier into v_seq;

  return 'CMD-' || to_char(v_jour, 'YYYYMMDD') || '-' || lpad(v_seq::text, 3, '0');
end;
$function$;

DROP FUNCTION IF EXISTS public.create_order_with_items(
  uuid, text, bigint, text, text, text, text, text, text, text,
  bigint, bigint, bigint, bigint, bigint, uuid, uuid, text, text, jsonb, uuid);

CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_tenant_id uuid,
  p_order_number text,
  p_total bigint,
  p_table_number text DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_service_type text DEFAULT 'dine_in',
  p_room_number text DEFAULT NULL,
  p_delivery_address text DEFAULT NULL,
  p_subtotal bigint DEFAULT NULL,
  p_tax_amount bigint DEFAULT 0,
  p_service_charge_amount bigint DEFAULT 0,
  p_discount_amount bigint DEFAULT 0,
  p_tip_amount bigint DEFAULT 0,
  p_coupon_id uuid DEFAULT NULL,
  p_server_id uuid DEFAULT NULL,
  p_display_currency text DEFAULT NULL,
  p_preparation_zone text DEFAULT 'kitchen',
  p_items jsonb DEFAULT '[]'::jsonb,
  p_client_request_id uuid DEFAULT NULL,
  p_awaiting_validation boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_order_number text;
  v_total bigint;
  v_item jsonb;
  v_session_id uuid;
  v_table_id uuid;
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
    INSERT INTO order_items (
      order_id, menu_item_id, item_name, item_name_en,
      quantity, price_at_order, customer_notes,
      modifiers, course, item_status, preparation_zone,
      selected_option, selected_variant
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
      v_item->'selected_variant'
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

REVOKE ALL ON FUNCTION public.create_order_with_items(
  uuid, text, bigint, text, text, text, text, text, text, text,
  bigint, bigint, bigint, bigint, bigint, uuid, uuid, text, text, jsonb, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, text, bigint, text, text, text, text, text, text, text,
  bigint, bigint, bigint, bigint, bigint, uuid, uuid, text, text, jsonb, uuid, boolean)
  TO service_role;

-- 3. Destockage : jamais pour une commande annulee.
CREATE OR REPLACE FUNCTION "public"."destock_order"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count INT := 0;
  v_item RECORD;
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
    WHERE reference_id = v_ref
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
        -v_required, v_ref, p_created_by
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
    WHERE sm.reference_id = v_ref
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
$$;

COMMIT;

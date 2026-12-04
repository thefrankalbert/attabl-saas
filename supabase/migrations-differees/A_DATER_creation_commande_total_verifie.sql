-- ===========================================================================
-- MIGRATION DIFFEREE. NE PAS DEPLACER dans supabase/migrations/ avant que le
-- code de la PR #531 soit deploye ET servi (verifier /api/version). Ce dossier
-- n'est lu par AUCUN outil ; le fichier recoit son horodatage le jour ou il
-- est deplace. Les tests pgTAP l'appliquent dans leur transaction
-- (supabase/tests/appliquer_total_verifie.sql).
-- ===========================================================================
--
-- Lot "commandes et argent" (audit 2026-12-03, constat 3.10), etape 8 :
-- A APPLIQUER APRES LE DEPLOIEMENT DU CODE de la meme PR.
--
-- POURQUOI. `create_order_with_items` etait la seule ecriture d'argent sans
-- garde en base : rien ne verifiait que le total correspond aux lignes.
--
-- CE QUE FAIT CE FICHIER. Meme fonction que l'etape 5
-- (20261204130400), plus un controle avant toute ecriture :
--   total = max(0, somme des lignes - remise) + taxes + service
--   sous-total (s'il est fourni) = somme des lignes
-- Refus 23514, indice `orders_total_incoherent`.
--
-- POURQUOI APRES LE CODE. L'ancien code calculait le total en unites majeures
-- PUIS le convertissait : avec une remise en pourcentage, l'arrondi pouvait
-- s'ecarter d'une unite de la somme des parties converties, et la commande
-- serait refusee. Le nouveau code calcule le total depuis les parties deja en
-- unites mineures.
--
-- Retour arriere, dans cet ordre :
--   1. rejouer supabase/migrations/20261204130400_creation_commande_numero_en_transaction.sql
--      (meme fonction, sans le controle ; son CREATE OR REPLACE remplace celle-ci) ;
--   2. verifier par EXISTENCE que le corps stocke ne contient plus
--      'orders_total_incoherent' :
--      select position('orders_total_incoherent' in pg_get_functiondef(
--        'public.create_order_with_items(uuid,text,bigint,text,text,text,text,text,text,text,bigint,bigint,bigint,bigint,bigint,uuid,uuid,text,text,jsonb,uuid,boolean)'::regprocedure)) = 0;
--   Le code de la PR fonctionne avec ou sans ce controle.

BEGIN;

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
  v_lignes bigint;
  v_facteur numeric;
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

COMMIT;

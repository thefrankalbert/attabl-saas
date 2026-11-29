-- Retour arriere de L2-B (fermeture des lectures d'argent, lot 2).
--
-- Remet les politiques SELECT et les trois fonctions dans l'etat d'AVANT L2-B.
-- Genere par programme depuis une base du banc portant L2-A sans L2-B
-- (2026-11-28), pas recopie a la main.
--
-- NON REVERSIBLE : le nettoyage des notifications (montant retire du corps) et
-- la reprise des cles de rappel (qui reste voulue : le code du lot 2 ecrit des
-- cles sur kitchen_id).
--
-- ORDRE : ce fichier d'abord, PUIS seulement un eventuel retour du code (un
-- retour du code avant celui-ci couperait l'ecran cuisine des postes de
-- cuisine).

BEGIN;

DROP TRIGGER IF EXISTS trg_orders_serveur_garde ON public.orders;
DROP FUNCTION IF EXISTS public.garder_serveur_de_commande();
DROP FUNCTION IF EXISTS private.est_ma_ligne_membre(uuid, uuid);
DROP POLICY IF EXISTS coupon_redemptions_tenant_select ON public.coupon_redemptions;
CREATE POLICY coupon_redemptions_tenant_select ON public.coupon_redemptions FOR SELECT TO authenticated USING ((tenant_id = ANY (get_my_tenant_ids_array())));
DROP POLICY IF EXISTS house_accounts_tenant_select ON public.house_accounts;
CREATE POLICY house_accounts_tenant_select ON public.house_accounts FOR SELECT TO authenticated USING ((tenant_id = ANY (get_my_tenant_ids_array())));
DROP POLICY IF EXISTS "Money managers can delete own tenant orders" ON public.orders;
CREATE POLICY "Money managers can delete own tenant orders" ON public.orders FOR DELETE USING (
  public.has_tenant_money_permission(tenant_id)
  AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = orders.id)
);
DROP FUNCTION IF EXISTS private.commande_a_un_paiement(uuid);
DROP POLICY IF EXISTS "Order managers can update own tenant orders" ON public.orders;
DROP FUNCTION IF EXISTS private.commande_lisible(uuid);
CREATE POLICY "Order managers can update own tenant orders" ON public.orders FOR UPDATE
  USING (public.has_tenant_write_permission(tenant_id, 'orders.take') OR public.has_tenant_write_permission(tenant_id, 'kitchen.track'))
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'orders.take') OR public.has_tenant_write_permission(tenant_id, 'kitchen.track'));
DROP POLICY IF EXISTS "Admins can view own tenant order items" ON public.order_items;
CREATE POLICY "Admins can view own tenant order items" ON public.order_items FOR SELECT USING ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.tenant_id = ANY (get_my_tenant_ids_array()))))));
DROP POLICY IF EXISTS order_items_tenant_select ON public.order_items;
CREATE POLICY order_items_tenant_select ON public.order_items FOR SELECT TO authenticated USING ((tenant_id = ANY (get_my_tenant_ids_array())));
DROP POLICY IF EXISTS order_notes_tenant_select ON public.order_notes;
CREATE POLICY order_notes_tenant_select ON public.order_notes FOR SELECT TO authenticated USING ((tenant_id = ANY (get_my_tenant_ids_array())));
DROP POLICY IF EXISTS "Admins can view own tenant orders" ON public.orders;
CREATE POLICY "Admins can view own tenant orders" ON public.orders FOR SELECT USING ((tenant_id = ANY (get_my_tenant_ids_array())));
DROP POLICY IF EXISTS payments_tenant_select ON public.payments;
CREATE POLICY payments_tenant_select ON public.payments FOR SELECT TO authenticated USING ((tenant_id = ANY (get_my_tenant_ids_array())));

CREATE OR REPLACE FUNCTION public.get_house_account_balances(p_tenant_id uuid)
 RETURNS TABLE(account_id uuid, name text, status text, open_orders bigint, outstanding bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  RETURN QUERY
  SELECT ha.id, ha.name, ha.status,
    COUNT(o.id) FILTER (
      WHERE coalesce(o.payment_status, 'pending') NOT IN ('paid','comp') AND o.status <> 'cancelled'
    )::bigint AS open_orders,
    COALESCE(SUM(
      CASE WHEN coalesce(o.payment_status, 'pending') NOT IN ('paid','comp') AND o.status <> 'cancelled'
        THEN (o.total + COALESCE(o.tip_amount,0))
             - COALESCE((SELECT SUM(CASE WHEN p.status='refunded' THEN -p.amount ELSE p.amount END)
                         FROM payments p WHERE p.order_id = o.id), 0)
        ELSE 0 END), 0)::bigint AS outstanding
  FROM house_accounts ha
  LEFT JOIN orders o ON o.house_account_id = ha.id AND o.tenant_id = ha.tenant_id
  WHERE ha.tenant_id = p_tenant_id
  GROUP BY ha.id, ha.name, ha.status, ha.created_at
  ORDER BY ha.created_at DESC;
END; $function$;

CREATE OR REPLACE FUNCTION public.get_staff_stock_report(p_tenant_id uuid, p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS TABLE(author_id uuid, author_name text, out_qty numeric, in_qty numeric, movements_count bigint, manual_remove_qty numeric, adjustment_out_qty numeric, order_destock_qty numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ BEGIN PERFORM public.assert_tenant_reports(p_tenant_id); RETURN QUERY SELECT * FROM public.get_staff_stock_report_brut(p_tenant_id, p_start, p_end); END; $function$;

CREATE OR REPLACE FUNCTION public.get_orders_for_tracking(p_tenant_id uuid, p_order_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[];
  v_n integer;
begin
  -- Aplatissement: neutralise un tableau imbriqué ET renormalise les bornes a 1.
  v_ids := array(select unnest(p_order_ids));
  v_n := coalesce(cardinality(v_ids), 0);

  -- Les 200 plus recentes: le client empile a la fin a chaque commande.
  if v_n > 200 then
    v_ids := v_ids[(v_n - 199):v_n];
  end if;

  return (
    select coalesce(jsonb_agg(row_to_json(o) order by o.created_at desc), '[]'::jsonb)
    from (
      select
        ord.id,
        ord.order_number,
        ord.table_number,
        ord.status,
        ord.total,
        ord.subtotal,
        ord.tip_amount,
        ord.discount_amount,
        ord.tax_amount,
        ord.service_charge_amount,
        ord.service_type,
        ord.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'item_name', oi.item_name,
            'item_name_en', oi.item_name_en,
            'quantity', oi.quantity,
            'price_at_order', oi.price_at_order,
            'menu_item_id', oi.menu_item_id,
            'image_url', mi.image_url,
            'modifiers', coalesce(oi.modifiers, '[]'::jsonb),
            'customer_notes', oi.customer_notes
          ))
          from order_items oi
          left join menu_items mi on mi.id = oi.menu_item_id
          where oi.order_id = ord.id
        ), '[]'::jsonb) as order_items
      from orders ord
      where ord.tenant_id = p_tenant_id
        and ord.id = any(v_ids)
    ) o
  );
end;
$function$;

COMMIT;

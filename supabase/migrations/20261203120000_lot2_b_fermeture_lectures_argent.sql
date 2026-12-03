-- ===========================================================================
-- MIGRATION DATEE (lot 2, L2-B). Elle etait differee ; elle est maintenant
-- dans supabase/migrations/ avec son horodatage et rejouee par la suite pgTAP
-- (scripts/run-pgtap.sh). Elle ne s'applique en production qu'APRES le critere
-- des 72 heures (conception E.4), hors service, par
-- scripts/appliquer-migrations-ciblees.sh --confirmer, avec l'accord ecrit du
-- proprietaire. Jamais avant le code du lot 2 servi.
-- ===========================================================================
--
-- Lot 2 des roles du personnel, L2-B : RETRAIT d'acces. Ferme en base les
-- lectures d'argent par poste (docs/roles-personnel/conception-lot2.md, C.2,
-- C.5, C.6, C.8, C.11).
--
-- PREALABLES, tous requis (conception E.4, a recopier dans le deroule).
--   1. L2-A (20261128130000) appliquee.
--   2. Le code du lot 2 servi depuis 72 heures au moins, chaque restaurant
--      actif ayant eu un service dans l'intervalle.
--   3. Zero LECTURE d'ancien ecran cuisine sur 24 heures dans les journaux de
--      l'API de la base (signature et temoin : conception E.4 point 2).
--   4. Repetition du banc ecrite dans le deroule ; equipes prevenues.
--   5. Dernier restaurant ferme depuis plus de 6 heures ; sauvegarde ; accord
--      ecrit du proprietaire.
--
-- CE QUE CE FICHIER FAIT.
--   - Une seule politique SELECT par table sur orders, order_items, payments,
--     order_notes, coupon_redemptions, house_accounts : argent (reports.money),
--     caisse (orders.pay : journee de service, non soldees, marque de caisse),
--     salle (ses commandes ; sans serveur et ses tables sur 24 heures), jamais
--     en plus de la caisse. L'historique de ses commandes et de ses
--     encaissements demande `reports.own`.
--   - Garde de `orders.server_id` : on ne prend en charge qu'une commande sans
--     serveur, et pour soi.
--     La cuisine ne lit plus aucune de ces tables : elle a ses deux vues.
--   - Gardes de get_house_account_balances et get_staff_stock_report.
--   - get_orders_for_tracking : montants seulement sur 24 heures.
--   - Derniere reprise des cles de rappel ; notifications sans montant.
--
-- RETOUR ARRIERE : supabase/retour-arriere/A_DATER_retour_lot2_b.sql (le
-- nettoyage des notifications et le retrait des rappels en double ne sont pas
-- reversibles).

BEGIN;

DO $garde$
BEGIN
  IF to_regprocedure('private.journees_caisse()') IS NULL
     OR to_regclass('public.kitchen_orders') IS NULL THEN
    RAISE EXCEPTION 'L2-B refusee : L2-A (20261128130000) n''est pas appliquee';
  END IF;
END
$garde$;

-- ---------------------------------------------------------------------------
-- 1. C.2 Politiques SELECT
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Admins can view own tenant orders" ON public.orders;
CREATE POLICY "Admins can view own tenant orders" ON public.orders FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT private.tenants_lecture_argent())::uuid[])
  OR (
    tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
    AND (
      -- borne constante par requete (indexable), puis borne du restaurant
      (created_at >= (SELECT private.journee_caisse_min())
       AND created_at >= ((SELECT private.journees_caisse()) ->> tenant_id::text)::timestamptz)
      -- encaissee aujourd'hui
      OR (paid_at >= (SELECT private.journee_caisse_min())
          AND paid_at >= ((SELECT private.journees_caisse()) ->> tenant_id::text)::timestamptz)
      -- paiement change ou annulation, aujourd'hui, par un membre
      OR (caisse_at >= (SELECT private.journee_caisse_min())
          AND caisse_at >= ((SELECT private.journees_caisse()) ->> tenant_id::text)::timestamptz)
      -- non soldee : predicat POSITIF, celui de idx_orders_non_soldees
      OR ((payment_status IS NULL OR payment_status IN ('pending', 'partial')) AND status <> 'cancelled')
    )
  )
  -- Salle. PAS pour qui est deja a la caisse (`orders.pay` en entier) : la
  -- decision 5 le tient a la journee de service, sans ajout. Sans cette
  -- exclusion, un poste de caisse lisait les commandes sans serveur de la veille
  -- (24 heures) et gardait a vie toute commande dont il se faisait le serveur.
  OR (
    tenant_id = ANY ((SELECT private.tenants_salle())::uuid[])
    AND NOT tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
    AND (
      -- ses commandes : en cours (24 heures, ou non soldees) pour le travail ;
      -- l'historique seulement avec "Ses propres ventes" (`reports.own`)
      (server_id = ANY ((SELECT private.mes_lignes_membre())::uuid[])
       AND (tenant_id = ANY ((SELECT public.tenants_avec_droit('reports.own'))::uuid[])
            OR created_at >= now() - interval '24 hours'
            OR ((payment_status IS NULL OR payment_status IN ('pending', 'partial')) AND status <> 'cancelled')))
      OR (
        tenant_id = ANY ((SELECT public.tenants_avec_droit('orders.take'))::uuid[])
        AND created_at >= now() - interval '24 hours'
        AND (server_id IS NULL OR table_id = ANY ((SELECT private.mes_tables_servies())::uuid[]))
      )
    )
  )
);

-- Ecriture directe de `orders` : `kitchen.track` n'y donne plus droit. Un UPDATE
-- sans filtre ni RETURNING n'applique PAS la politique SELECT (PostgreSQL ne
-- l'exige que si la requete lit une colonne) : avec `kitchen.track` dans la
-- politique UPDATE, un poste de cuisine modifiait encore toutes les commandes
-- du restaurant d'un `PATCH` sans filtre (mesure du banc : UPDATE 8). La
-- cuisine ecrit par la vue `kitchen_orders`, qui ne depend pas de cette
-- politique. `order_items` n'a pas ce defaut : sa politique UPDATE lit deja
-- `orders`.
--
-- Meme raison, second effet : la ligne a modifier doit etre LISIBLE par
-- l'appelant. Sans cela, un poste de caisse ecrivait `paid_at` d'anciennes
-- commandes soldees qu'il ne lit pas (UPDATE sans filtre), et elles entraient
-- dans sa fenetre du jour. La politique UPDATE ne peut pas relire `orders`
-- elle-meme (recursion) : elle passe par une fonction INVOKER en plpgsql, dont
-- la requete est planifiee a part et subit la politique SELECT de l'appelant.
-- Une seule regle de lecture, pas de copie du predicat.
CREATE OR REPLACE FUNCTION private.commande_lisible(p_order_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = '' AS $function$
BEGIN
  RETURN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order_id);
END;
$function$;
REVOKE ALL ON FUNCTION private.commande_lisible(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.commande_lisible(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Order managers can update own tenant orders" ON public.orders;
CREATE POLICY "Order managers can update own tenant orders" ON public.orders FOR UPDATE
  USING (public.has_tenant_write_permission(tenant_id, 'orders.take') AND private.commande_lisible(id))
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'orders.take'));

-- Le serveur d'une commande decide qui la lit (branche salle ci-dessus) et a
-- qui "Mes ventes" l'attribue. Sans garde, un membre se faisait le serveur de
-- commandes pour les garder lisibles, ou prenait celles d'un collegue
-- (`server_id` est une colonne libre de la garde d'argent). Seul
-- `reports.money` reaffecte librement (il lit deja tout). `settings.edit` n'y
-- suffit PAS : un membre qui l'a sans `reports.money` se serait attribue
-- d'anciennes commandes pour les lire par la branche de salle. Regle : sans
-- `reports.money`, on ne peut que PRENDRE EN CHARGE une
-- commande sans serveur (NULL vers sa propre ligne de membre de ce restaurant),
-- et seulement tant qu'elle n'est ni reglee ni annulee : la regle que la route
-- de prise en charge applique deja (assignment.service.ts). Se faire le serveur
-- de commandes deja soldees ne sert qu'a s'en garder la lecture.
-- SECURITY INVOKER voulu : la cle de service et les fonctions SECURITY DEFINER
-- (creation de commande, reaffectation) ne sont pas concernees.
CREATE OR REPLACE FUNCTION private.est_ma_ligne_membre(p_admin_user_id uuid, p_tenant_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users au
     WHERE au.id = p_admin_user_id
       AND au.tenant_id = p_tenant_id
       AND au.user_id = (SELECT auth.uid())
       AND au.is_active IS TRUE
       AND au.deleted_at IS NULL);
$function$;
REVOKE ALL ON FUNCTION private.est_ma_ligne_membre(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.est_ma_ligne_membre(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.garder_serveur_de_commande() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND NEW.server_id IS DISTINCT FROM OLD.server_id
     AND NOT (public.is_super_admin()
              OR public.has_tenant_write_permission(NEW.tenant_id, 'reports.money'))
     AND NOT (OLD.server_id IS NULL
              AND OLD.status <> 'cancelled'
              AND (OLD.payment_status IS NULL OR OLD.payment_status IN ('pending', 'partial'))
              AND private.est_ma_ligne_membre(NEW.server_id, NEW.tenant_id)) THEN
    RAISE EXCEPTION 'Only an open, unassigned order can be claimed, and only for oneself'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.garder_serveur_de_commande() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_orders_serveur_garde ON public.orders;
CREATE TRIGGER trg_orders_serveur_garde BEFORE UPDATE OF server_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.garder_serveur_de_commande();

DROP POLICY IF EXISTS "order_items_tenant_select" ON public.order_items;
DROP POLICY IF EXISTS "Admins can view own tenant order items" ON public.order_items;
CREATE POLICY "Admins can view own tenant order items" ON public.order_items FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT private.tenants_lecture_argent())::uuid[])
  OR (
    (tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
     OR tenant_id = ANY ((SELECT private.tenants_salle())::uuid[]))
    -- passe par la RLS de orders : herite la regle de la caisse et celle du serveur
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id)
  )
);

DROP POLICY IF EXISTS "payments_tenant_select" ON public.payments;
CREATE POLICY "payments_tenant_select" ON public.payments FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT private.tenants_lecture_argent())::uuid[])
  OR (
    (tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
     OR tenant_id = ANY ((SELECT private.tenants_salle())::uuid[]))
    AND (
      -- ses propres encaissements, de toute date : avec `reports.own` seulement
      (created_by = ANY ((SELECT private.mes_lignes_membre())::uuid[])
       AND tenant_id = ANY ((SELECT public.tenants_avec_droit('reports.own'))::uuid[]))
      -- les paiements du jour, pour la caisse
      OR (tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
          AND created_at >= (SELECT private.journee_caisse_min())
          AND created_at >= ((SELECT private.journees_caisse()) ->> tenant_id::text)::timestamptz)
      OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = payments.order_id)
    )
  )
);

-- order_notes porte order_id : elle herite de la lecture de orders.
DROP POLICY IF EXISTS "order_notes_tenant_select" ON public.order_notes;
CREATE POLICY "order_notes_tenant_select" ON public.order_notes FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT public.get_my_tenant_ids_array())::uuid[])
  AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_notes.order_id)
);

DROP POLICY IF EXISTS "coupon_redemptions_tenant_select" ON public.coupon_redemptions;
CREATE POLICY "coupon_redemptions_tenant_select" ON public.coupon_redemptions FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT private.tenants_lecture_argent())::uuid[])
  OR (tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = coupon_redemptions.order_id))
);

DROP POLICY IF EXISTS "house_accounts_tenant_select" ON public.house_accounts;
CREATE POLICY "house_accounts_tenant_select" ON public.house_accounts FOR SELECT TO authenticated USING (
  tenant_id = ANY ((SELECT private.tenants_lecture_argent())::uuid[])
  OR tenant_id = ANY ((SELECT private.tenants_caisse())::uuid[])
);

-- La politique DELETE de orders lisait `payments` avec les droits de
-- l'appelant. Deux raisons de passer par une fonction SECURITY DEFINER :
--   1. `payments` herite desormais de `orders` : la sous-requete fermait un
--      cycle (orders -> payments -> orders) et PostgreSQL refusait TOUTE
--      suppression par "infinite recursion detected in policy" (mesure du banc) ;
--   2. l'autorite sur l'argent (les quatre droits) n'implique pas
--      `reports.money` : sans lui, les paiements anciens seraient invisibles et
--      "aucun paiement" serait vrai a tort. La regle "une commande qui a un
--      paiement ne se supprime pas" doit juger TOUS les paiements.
CREATE OR REPLACE FUNCTION private.commande_a_un_paiement(p_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = p_order_id);
$function$;
REVOKE ALL ON FUNCTION private.commande_a_un_paiement(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.commande_a_un_paiement(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Money managers can delete own tenant orders" ON public.orders;
CREATE POLICY "Money managers can delete own tenant orders" ON public.orders FOR DELETE USING (
  public.has_tenant_money_permission(tenant_id) AND NOT private.commande_a_un_paiement(id)
);

-- ---------------------------------------------------------------------------
-- 2. C.5 et C.8 Fonctions : ardoises, rapport de stock par personne, suivi
-- ---------------------------------------------------------------------------
-- Corps repris tels quels de l'instantane ; seules les gardes et la borne de
-- 24 heures changent. Signatures et droits inchanges.

CREATE OR REPLACE FUNCTION public.get_house_account_balances(p_tenant_id uuid)
 RETURNS TABLE(account_id uuid, name text, status text, open_orders bigint, outstanding bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);
  -- Ardoises : argent ou caisse (orders.pay en entier). Le gerant sans
  -- encaissement doit pouvoir les lire.
  IF NOT (auth.role() = 'service_role' OR public.is_super_admin()
          OR public.has_tenant_write_permission(p_tenant_id, 'reports.money')
          OR public.has_tenant_write_permission(p_tenant_id, 'orders.pay')) THEN
    RAISE EXCEPTION 'House accounts require the orders.pay or reports.money permission'
      USING ERRCODE = '42501';
  END IF;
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
AS $function$ BEGIN PERFORM public.assert_tenant_reports(p_tenant_id); PERFORM public.assert_inventory_view(p_tenant_id); RETURN QUERY SELECT * FROM public.get_staff_stock_report_brut(p_tenant_id, p_start, p_end); END; $function$;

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
  -- Aplatissement: neutralise un tableau imbrique ET renormalise les bornes a 1.
  v_ids := array(select unnest(p_order_ids));
  v_n := coalesce(cardinality(v_ids), 0);

  -- Les 200 plus recentes: le client empile a la fin a chaque commande.
  if v_n > 200 then
    v_ids := v_ids[(v_n - 199):v_n];
  end if;

  -- C.8 : les montants ne sont rendus que pour une commande de moins de 24
  -- heures. Une fuite d'identifiant ne donne alors, au pire, que la journee.
  return (
    select coalesce(jsonb_agg(row_to_json(o) order by o.created_at desc), '[]'::jsonb)
    from (
      select
        ord.id,
        ord.order_number,
        ord.table_number,
        ord.status,
        case when ord.created_at >= now() - interval '24 hours' then ord.total end as total,
        case when ord.created_at >= now() - interval '24 hours' then ord.subtotal end as subtotal,
        case when ord.created_at >= now() - interval '24 hours' then ord.tip_amount end as tip_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.discount_amount end as discount_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.tax_amount end as tax_amount,
        case when ord.created_at >= now() - interval '24 hours' then ord.service_charge_amount end as service_charge_amount,
        ord.service_type,
        ord.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'item_name', oi.item_name,
            'item_name_en', oi.item_name_en,
            'quantity', oi.quantity,
            'price_at_order', case when ord.created_at >= now() - interval '24 hours' then oi.price_at_order end,
            'menu_item_id', oi.menu_item_id,
            'image_url', mi.image_url,
            -- les options portent un prix : passe 24 heures, libelles seuls
            'modifiers', case when ord.created_at >= now() - interval '24 hours'
                              then coalesce(oi.modifiers, '[]'::jsonb)
                              else coalesce(private.sans_prix(oi.modifiers), '[]'::jsonb) end,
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

-- ---------------------------------------------------------------------------
-- 3. C.11 Derniere reprise des cles de rappel
-- ---------------------------------------------------------------------------
-- Le nouveau code reprend les cles a chaque passage de la tache des rappels
-- (fonction de L2-A). Ici, une derniere passe sans borne de date, puis le
-- retrait des restes : une ligne que la reprise a laissee parce que sa cle
-- reprise existait deja (doublon exact d'un rappel du nouveau code). Sans ce
-- retrait, elle garderait un orders.id lisible par son destinataire.
SELECT public.reprendre_cles_rappels(NULL);
DELETE FROM public.reminders r
 USING public.orders o
 WHERE r.rule IN ('order_ready_not_served', 'order_not_started')
   AND r.tenant_id = o.tenant_id
   AND o.id = CASE WHEN r.subject_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
                   THEN left(r.subject_key, 36)::uuid END;

-- ---------------------------------------------------------------------------
-- 4. C.6 Notifications communes sans montant
-- ---------------------------------------------------------------------------
-- "Nouvelle commande ... - 12 500 FCFA" devient "Nouvelle commande ...".
-- NON REVERSIBLE (le montant n'est conserve nulle part ailleurs que dans orders).
-- @nettoyage-notifications:debut (lot2_notifications_sans_montant rejoue ce bloc)
UPDATE public.notifications
   SET body = split_part(body, ' - ', 1)
 WHERE user_id IS NULL
   AND body LIKE '% - %'
   AND title LIKE 'Nouvelle commande%';
-- @nettoyage-notifications:fin

-- ---------------------------------------------------------------------------
-- 5. Controle final : UNE politique SELECT par table, sinon tout s'annule
-- ---------------------------------------------------------------------------
DO $controle$
DECLARE
  v_ecart text;
BEGIN
  SELECT string_agg(t.nom || '=' || t.n, ', ') INTO v_ecart
  FROM (
    SELECT x.nom, (SELECT count(*) FROM pg_policies p
                    WHERE p.schemaname = 'public' AND p.tablename = x.nom
                      AND p.cmd IN ('SELECT', 'ALL')) AS n
      FROM unnest(ARRAY['orders', 'order_items', 'payments', 'order_notes',
                        'coupon_redemptions', 'house_accounts']) AS x(nom)
  ) t
  WHERE t.n <> 1;
  IF v_ecart IS NOT NULL THEN
    RAISE EXCEPTION 'L2-B : nombre de politiques de lecture inattendu (%)', v_ecart;
  END IF;
END
$controle$;

COMMIT;

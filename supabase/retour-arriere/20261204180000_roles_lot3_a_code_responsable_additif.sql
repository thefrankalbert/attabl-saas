-- Retour arriere de 20261204180000_roles_lot3_a_code_responsable_additif.sql.
-- A n'appliquer que tant que le code du lot 3 n'est PAS servi (il appelle les
-- fonctions supprimees ici). Corps d'origine recopies de supabase/schema.sql
-- (instantane 20261204140000). Les codes, autorisations et sessions de caisse
-- sont perdus (aucune donnee de production n'en depend avant le code).
BEGIN;

CREATE OR REPLACE FUNCTION "public"."refuser_argent_sans_orders_pay"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  -- B138: la commande est-elle offerte ou remboursee, avant et apres.
  v_argent_avant boolean :=
    coalesce(OLD.payment_status, '') IN ('comp', 'refunded') OR coalesce(OLD.is_comp, false);
  v_argent_apres boolean :=
    coalesce(NEW.payment_status, '') IN ('comp', 'refunded') OR coalesce(NEW.is_comp, false);
  v_hors_cuisine boolean;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- B144: une commande annulee ne revient pas. L'annulation a rendu le stock et
  -- le coupon; la sortir de `cancelled` ne les reprend pas. Aucun client, quel
  -- que soit son droit (l'application ne fait jamais cette transition).
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande annulee ne peut pas revenir: creez une nouvelle commande'
      USING ERRCODE = '42501';
  END IF;

  -- B68: une commande payee ne s'annule pas; elle se rembourse.
  IF OLD.payment_status = 'paid'
     AND NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION
      'Une commande payee ne peut pas etre annulee: utilisez un remboursement'
      USING ERRCODE = '42501';
  END IF;

  -- LISTE BLANCHE, comme la section 10 pour `order_items`. Sans `orders.pay`,
  -- seules ces colonnes peuvent changer: faire avancer la commande (`status`,
  -- `served_at`), la prendre en charge (`server_id`), et `updated_at` que le
  -- declencheur update_orders_updated_at reecrit de toute facon. Une premiere
  -- version listait au contraire les colonnes INTERDITES: toute colonne
  -- oubliee restait ouverte au serveur par l'API directe, y compris
  -- `wave_checkout_id` et `orange_money_pay_token`, qui relient un paiement
  -- mobile a SA commande (les reecrire fait payer une commande par l'argent
  -- d'une autre). Une colonne ajoutee plus tard est gardee par defaut.
  -- Les seuls UPDATE applicatifs sous jeton d'employe sans `orders.pay`
  -- (order-lifecycle: status + served_at; assignment.service: server_id)
  -- n'ecrivent que ces colonnes.
  v_hors_cuisine :=
       (to_jsonb(NEW) - ARRAY['status', 'served_at', 'server_id', 'updated_at'])
         IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'served_at', 'server_id', 'updated_at']);

  IF (
       v_hors_cuisine
       -- Annuler une note impayee apres avoir pris l'argent est le
       -- detournement classique: l'annulation reste une operation d'argent.
       OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled')
     )
     -- Jugee sur le restaurant PROPRIETAIRE (OLD), comme les autres gardes.
     AND NOT public.has_tenant_write_permission(OLD.tenant_id, 'orders.pay')
  THEN
    RAISE EXCEPTION
      'Encaisser, annuler, changer la note d''une table ou mettre sur une ardoise exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  -- B138: offrir ou rembourser exige l'autorite sur l'argent (regle reprise de
  -- l'ancien WITH CHECK de la politique UPDATE). Sur une commande deja offerte
  -- ou remboursee, seul le suivi de cuisine reste libre: toute autre colonne,
  -- ou l'annulation, exige aussi cette autorite.
  IF (v_argent_avant OR v_argent_apres)
     AND (
       NOT v_argent_avant
       OR v_hors_cuisine
       OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled')
     )
     AND NOT public.has_tenant_money_permission(OLD.tenant_id)
  THEN
    RAISE EXCEPTION
      'Offrir, rembourser ou modifier une commande offerte ou remboursee exige l''autorite sur l''argent'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."exiger_registre_rembourse_pour_annuler"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_status text;
  v_payment_status text;
  v_total bigint;
  v_tip bigint;
  v_tenant uuid;
  v_du numeric;
  v_net numeric;
BEGIN
  -- Lu a la validation de la transaction, pas au moment de l'ecriture.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NULL;
  END IF;

  -- Etat COURANT: si la meme transaction a fait repartir la commande d'un
  -- autre statut, il n'y a plus d'annulation a juger.
  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.tenant_id
    INTO v_status, v_payment_status, v_total, v_tip, v_tenant
    FROM public.orders o
   WHERE o.id = NEW.id;

  IF FOUND THEN
    IF v_status IS DISTINCT FROM 'cancelled' THEN
      RETURN NULL;
    END IF;
  ELSE
    -- Ligne invisible ou supprimee dans la meme transaction: on juge sur la
    -- valeur ecrite. Ferme par defaut.
    v_payment_status := NEW.payment_status;
    v_total := NEW.total;
    v_tip := NEW.tip_amount;
    v_tenant := NEW.tenant_id;
  END IF;

  v_du := coalesce(v_total, 0) + coalesce(v_tip, 0);

  -- Meme calcul que exiger_registre_pour_paid (20261124100000).
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount
                           WHEN p.status = 'completed' THEN p.amount
                           ELSE 0 END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = NEW.id
     AND p.tenant_id = v_tenant;

  -- Regle 1: commande reglee. Il faut un remboursement, quel que soit le role.
  IF v_payment_status = 'paid' OR v_net >= greatest(v_du, 1) THEN
    RAISE EXCEPTION
      'Une commande payee ne s''annule pas: il faut d''abord la rembourser'
      USING ERRCODE = '42501',
            HINT = 'orders_annulation_exige_remboursement';
  END IF;

  -- Regle 2: de l'argent reste en caisse. Decision de l'autorite sur l'argent.
  IF v_net > 0 AND NOT public.has_tenant_money_permission(v_tenant) THEN
    RAISE EXCEPTION
      'Annuler une commande dont l''argent est encore en caisse exige l''autorite sur l''argent'
      USING ERRCODE = '42501',
            HINT = 'orders_annulation_exige_autorite_argent';
  END IF;

  RETURN NULL;
END;
$$;





CREATE OR REPLACE FUNCTION "public"."close_table_session_if_settled"("p_session_id" "uuid", "p_tenant_id" "uuid", "p_stale_before" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_require_served" boolean DEFAULT true) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_table_number text;
  v_stale_before timestamptz;
begin
  -- Membre du restaurant, super admin ou service_role; refus sinon.
  perform public.assert_tenant_member(p_tenant_id);

  if coalesce(auth.role(), '') <> 'service_role' then
    if not p_require_served then
      raise exception 'access denied: manual table release is server-side only'
        using errcode = '42501';
    end if;
    -- Meme droit que la policy UPDATE de table_sessions: un employe connecte
    -- ne ferme une table que s'il peut encaisser. Les gestes de cuisine et de
    -- salle passent par le serveur applicatif (service_role).
    if not public.has_tenant_write_permission(p_tenant_id, 'orders.pay') then
      raise exception 'access denied: closing a table requires orders.pay'
        using errcode = '42501';
    end if;
  end if;

  -- Le delai "commande payee jamais servie" ne se negocie pas: seul le serveur
  -- applicatif (service_role) le fournit. Un employe connecte qui passerait sa
  -- propre limite (ex: now()) liberait une table payee encore en cuisine.
  v_stale_before := case
    when coalesce(auth.role(), '') = 'service_role' then p_stale_before
    -- Meme valeur que STALE_PAID_ORDER_MS (src/services/order/order-lifecycle.ts).
    else now() - interval '2 hours'
  end;

  select table_number into v_table_number
  from public.table_sessions
  where id = p_session_id and tenant_id = p_tenant_id and status = 'open';
  if v_table_number is null then
    return 'not_open';
  end if;

  -- MEME cle que create_order_with_items: les deux s'excluent mutuellement.
  perform pg_advisory_xact_lock(
    hashtext('table_session:' || p_tenant_id::text || ':' || v_table_number)
  );

  if exists (
    select 1
    from public.orders o
    where o.tenant_id = p_tenant_id
      and o.session_id = p_session_id
      and o.status <> 'cancelled'
      and (
        coalesce(o.payment_status, 'pending') in ('pending', 'partial')
        or (
          p_require_served
          and o.status not in ('delivered', 'served')
          and (v_stale_before is null or o.created_at > v_stale_before)
        )
      )
  ) then
    return 'unsettled';
  end if;

  update public.table_sessions
  set status = 'closed', closed_at = now()
  where id = p_session_id and tenant_id = p_tenant_id and status = 'open';

  return case when found then 'closed' else 'not_open' end;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."record_tender"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_amount" bigint DEFAULT NULL::bigint, "p_method" "text" DEFAULT NULL::"text", "p_client_request_id" "uuid" DEFAULT NULL::"uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid", "p_require_pending" boolean DEFAULT false, "p_tip_ajout" bigint DEFAULT 0) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_service boolean := auth.role() = 'service_role';
  v_auteur uuid;
  v_o record;
  v_net bigint;
  v_reste bigint;
  v_montant bigint;
  v_payment_id uuid;
  v_cle_commande uuid;
  v_etat jsonb;
BEGIN
  -- (1) Appartenance : 42501 si l'appelant n'est pas membre du restaurant.
  PERFORM public.assert_tenant_member(p_tenant_id);

  -- (2) Droit et auteur. Le role service (route caisse) a deja verifie la
  -- session et le droit ; l'auteur qu'il nomme doit etre un membre de CE
  -- restaurant.
  IF v_service OR public.is_super_admin() THEN
    IF p_created_by IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.admin_users a
       WHERE a.id = p_created_by AND a.tenant_id = p_tenant_id
         AND a.is_active IS TRUE AND a.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Auteur inconnu pour ce restaurant' USING ERRCODE = '22023';
    END IF;
    v_auteur := p_created_by;
  ELSE
    SELECT a.id INTO v_auteur
      FROM public.admin_users a
     WHERE a.user_id = (SELECT auth.uid())
       AND a.tenant_id = p_tenant_id
       AND a.is_active IS TRUE
       AND a.deleted_at IS NULL
     LIMIT 1;
    IF v_auteur IS NULL THEN
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
    IF NOT public.has_tenant_write_permission(p_tenant_id, 'orders.pay') THEN
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- (3) Entrees.
  IF p_method IS NULL
     OR p_method NOT IN ('cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu' USING ERRCODE = '22023', HINT = 'payments_moyen_inconnu';
  END IF;
  IF p_amount IS NOT NULL AND p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;

  -- (4) Verrou de la commande : serialise tous les mouvements de caisse.
  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.display_currency
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  -- (5) Rejeu : meme cle sur la meme commande = meme versement.
  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id, p.order_id INTO v_payment_id, v_cle_commande
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    IF FOUND THEN
      IF v_cle_commande IS DISTINCT FROM p_order_id THEN
        RAISE EXCEPTION 'Cle d''encaissement deja utilisee pour une autre commande'
          USING ERRCODE = '23505', HINT = 'cle_autre_commande';
      END IF;
      IF NOT v_service THEN
        RETURN jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
      END IF;
      RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
             || jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
    END IF;
  END IF;

  IF v_o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande annulee'
      USING ERRCODE = '22023', HINT = 'commande_annulee';
  END IF;
  IF v_o.payment_status = 'comp' THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande offerte'
      USING ERRCODE = '22023', HINT = 'commande_offerte';
  END IF;
  IF (coalesce(p_require_pending, false) OR coalesce(p_tip_ajout, 0) > 0)
     AND v_o.payment_status IS DISTINCT FROM 'pending' THEN
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;

  -- (6) Pourboire de la caisse, sous le meme verrou.
  IF coalesce(p_tip_ajout, 0) > 0 THEN
    IF coalesce(v_o.tip_amount, 0) + p_tip_ajout >
         (CASE WHEN v_o.display_currency IN ('EUR', 'USD') THEN 100000000 ELSE 1000000 END) THEN
      RAISE EXCEPTION 'Pourboire trop eleve' USING ERRCODE = '22023';
    END IF;
    UPDATE public.orders o
       SET tip_amount = coalesce(o.tip_amount, 0) + p_tip_ajout
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
    v_o.tip_amount := coalesce(v_o.tip_amount, 0) + p_tip_ajout;
  END IF;

  -- (7) Plafond au solde du, net lu APRES le verrou.
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_reste := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0) - v_net;
  v_montant := coalesce(p_amount, v_reste);

  -- Du nul : une commande a 0 encore 'pending' se solde par une ligne a 0,
  -- reservee a l'autorite argent (meme regle que la garde du registre).
  IF p_amount IS NULL AND v_montant = 0 AND v_net = 0 AND v_o.payment_status = 'pending' THEN
    IF NOT (v_service OR public.is_super_admin() OR public.has_tenant_money_permission(p_tenant_id)) THEN
      RAISE EXCEPTION 'Solder une commande a 0 exige l''autorite sur l''argent' USING ERRCODE = '42501';
    END IF;
  ELSIF p_amount IS NULL AND v_montant <= 0 THEN
    -- "Encaisser le solde" d'une commande deja soldee : rien a faire.
    IF NOT v_service THEN
      RETURN jsonb_build_object('inserted', false, 'payment_id', NULL);
    END IF;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;
  IF v_montant > v_reste THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  -- (8) Versement (devise posee par trg_payments_devise). Une cle posee en
  -- concurrence sur une autre commande leve 23505 : conflit, pas un rejeu.
  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur, p_client_request_id)
  RETURNING id INTO v_payment_id;

  -- Marque de caisse du lot 2 (C.12) : le declencheur INVOKER ne la pose pas
  -- en DEFINER. Un membre qui encaisse une commande non soldee (donc deja
  -- lisible par sa caisse) la marque, comme l'ancienne ecriture directe.
  IF NOT v_service THEN
    UPDATE public.orders o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  -- (9) Statut, paid_at, moyen, table : dans la meme transaction.
  v_etat := private.recalculer_reglement(p_order_id, p_tenant_id);
  IF NOT v_service THEN
    RETURN jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
  END IF;
  RETURN v_etat || jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."encaisser_commande"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_method" "text", "p_tip_ajout" bigint DEFAULT 0, "p_client_request_id" "uuid" DEFAULT NULL::"uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_reponse jsonb;
  v_etat record;
BEGIN
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND NOT public.has_tenant_write_permission(p_tenant_id, 'orders.pay')
  THEN
    RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
  END IF;

  -- Etat lu par l'APPELANT (RLS) : deja reglee, partiellement payee, annulee
  -- ou hors de portee (NULL) : rien ne bascule, et la reponse dit pourquoi,
  -- comme avant.
  SELECT o.payment_status, o.status INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF NOT FOUND OR v_etat.payment_status IS DISTINCT FROM 'pending' OR v_etat.status = 'cancelled' THEN
    RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                              'status', v_etat.status);
  END IF;

  v_reponse := public.record_tender(p_order_id, p_tenant_id, NULL, p_method,
                                    p_client_request_id, p_created_by, true,
                                    coalesce(p_tip_ajout, 0));

  SELECT o.payment_status, o.status, o.session_id INTO v_etat
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  IF coalesce((v_reponse ->> 'inserted')::boolean, false) THEN
    RETURN jsonb_build_object('paid', true, 'session_id', v_etat.session_id);
  END IF;
  RETURN jsonb_build_object('paid', false, 'payment_status', v_etat.payment_status,
                            'status', v_etat.status);
END;
$$;

DROP FUNCTION IF EXISTS public.record_refund(uuid, uuid, numeric, text, uuid, uuid, uuid);

CREATE OR REPLACE FUNCTION "public"."record_refund"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_amount" numeric, "p_method" "text", "p_created_by" "uuid" DEFAULT NULL::"uuid", "p_client_request_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_total      numeric;
  v_tip        numeric;
  v_net        numeric;
  v_payment_id uuid;
  v_actor      uuid;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF auth.role() = 'service_role' OR public.is_super_admin() THEN
    v_actor := p_created_by;
  ELSE
    SELECT a.id INTO v_actor
    FROM public.admin_users AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND a.tenant_id = p_tenant_id
      AND a.is_active IS TRUE
      AND a.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'access denied: no active membership for tenant %', p_tenant_id
        USING ERRCODE = '42501';
    END IF;

    IF NOT public.has_tenant_money_permission(p_tenant_id) THEN
      RAISE EXCEPTION 'access denied: refund requires the money permission'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT id INTO v_payment_id
    FROM payments
    WHERE tenant_id = p_tenant_id
      AND client_request_id = p_client_request_id;
    IF FOUND THEN
      RETURN v_payment_id;
    END IF;
  END IF;

  SELECT total, COALESCE(tip_amount, 0)
    INTO v_total, v_tip
  FROM orders
  WHERE id = p_order_id AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN status = 'refunded' THEN -amount ELSE amount END), 0)
    INTO v_net
  FROM payments
  WHERE order_id = p_order_id AND tenant_id = p_tenant_id;

  IF p_amount > v_net THEN
    RAISE EXCEPTION 'Le montant du remboursement depasse le montant encaisse'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, p_amount, p_method, 'refunded', v_actor, p_client_request_id)
  RETURNING id INTO v_payment_id;

  -- Nouveau : statut recalcule dans la meme transaction (lot commandes), et
  -- marque de caisse pour un membre (l'ancien recalcul applicatif la posait).
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    UPDATE orders SET caisse_at = now() WHERE id = p_order_id AND tenant_id = p_tenant_id;
  END IF;
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_refund(uuid, uuid, numeric, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund(uuid, uuid, numeric, text, uuid, uuid) TO authenticated, service_role;

ALTER POLICY "Money managers can delete own tenant orders" ON public.orders
  USING (("public"."has_tenant_money_permission"("tenant_id") AND (NOT "private"."commande_a_un_paiement"("id"))));
ALTER POLICY "Money managers can delete own tenant order items" ON public.order_items
  USING (("public"."has_tenant_money_permission"("tenant_id") AND (EXISTS ( SELECT 1
   FROM "public"."orders" "o"
  WHERE (("o"."id" = "order_items"."order_id") AND ("o"."tenant_id" = "order_items"."tenant_id"))))));

DROP TRIGGER IF EXISTS trg_audit_log_actions_lot3_reservees ON public.audit_log;
DROP FUNCTION IF EXISTS public.refuser_journal_lot3_hors_fonction();
DROP FUNCTION IF EXISTS public.annuler_commande(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.offrir_commande(uuid, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.utiliser_autorisation(uuid, text, uuid, uuid, uuid, bigint);
DROP FUNCTION IF EXISTS public.demander_autorisation(uuid, text, uuid, text, uuid, uuid, bigint);
DROP FUNCTION IF EXISTS public.responsables_pour(uuid, text);
DROP FUNCTION IF EXISTS public.effacer_code_membre(uuid, uuid);
DROP FUNCTION IF EXISTS public.mon_code_defini(uuid);
DROP FUNCTION IF EXISTS public.definir_mon_code(uuid, text);
DROP FUNCTION IF EXISTS public.sessions_caisse(uuid, integer);
DROP FUNCTION IF EXISTS public.cloturer_caisse(uuid, bigint, text);
DROP FUNCTION IF EXISTS public.apercu_caisse(uuid);
DROP FUNCTION IF EXISTS public.refaire_comptage(uuid, text);
DROP FUNCTION IF EXISTS public.declarer_comptage(uuid, bigint);
DROP FUNCTION IF EXISTS public.ma_caisse(uuid);
DROP FUNCTION IF EXISTS public.ouvrir_caisse(uuid, bigint);
DROP FUNCTION IF EXISTS public.regler_fond_caisse(uuid, bigint);
DROP TABLE IF EXISTS public.cash_sessions;
DROP FUNCTION IF EXISTS private.especes_nettes(uuid, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS private.autorisation_de_la_transaction(text, uuid);
DROP FUNCTION IF EXISTS private.consommer_autorisation(uuid, text, uuid, uuid, uuid, bigint);
DROP FUNCTION IF EXISTS private.peut_encaisser(uuid, text);
DROP FUNCTION IF EXISTS private.moyens_compte_marchand();
DROP FUNCTION IF EXISTS private.code_valide(text);
DROP FUNCTION IF EXISTS private.droit_de_l_acte(text);
DROP FUNCTION IF EXISTS private.niveau_droit_membre(uuid, text);
DROP FUNCTION IF EXISTS private.egal_temps_constant(bytea, bytea);
DROP FUNCTION IF EXISTS private.nom_membre(uuid);
DROP FUNCTION IF EXISTS private.journaliser(uuid, text, text, uuid, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS private.ma_ligne_membre(uuid);
DROP TABLE IF EXISTS private.reglages_caisse;
DROP TABLE IF EXISTS private.autorisations;
DROP TABLE IF EXISTS private.essais_code_employes;
DROP TABLE IF EXISTS private.codes_responsables;

COMMIT;

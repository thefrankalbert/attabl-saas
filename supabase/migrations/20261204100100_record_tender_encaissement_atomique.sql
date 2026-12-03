-- Lot "commandes et argent" (audit 2026-12-03, constat 3.2).
--
-- POURQUOI. Un versement s'ecrivait par DEUX chemins differents, chacun en
-- plusieurs ecritures TypeScript :
--   - caisse (`apply-pos-payment.ts`) : bascule "payee", PUIS ligne au registre,
--     et en cas d'echec une compensation (`revertPaidFlip`) qui pouvait echouer
--     a son tour : commande payee SANS ligne au registre ;
--   - fiche commande (`payment.service.ts`) : ligne au registre, PUIS recalcul
--     du statut ; si le recalcul echouait, la commande restait "coincee" en
--     `partial` avec un registre solde (`resyncStatus`, message "rafraichissez").
--
-- CORRECTION. Une seule fonction, une seule transaction, sous verrou de la
-- commande : `record_tender`. Insertion du versement, recalcul du statut, de
-- `paid_at`, du moyen de paiement et fermeture de la session de table. Si une
-- etape echoue, Postgres annule tout. Le recalcul vit dans
-- `private.recalculer_reglement`, appele aussi par `record_refund` : plus aucun
-- recalcul en TypeScript.
--
-- SECURITY DEFINER (decision du proprietaire). Consequence assumee : les gardes
-- de table (`garder_ecriture_registre_paiements`, `refuser_reecriture_montants_
-- commande`) lisent `current_user`, qui vaut ici le proprietaire : elles laissent
-- passer. La fonction porte donc ELLE-MEME chaque controle :
--   - appartenance (`assert_tenant_member`) ; tenant jamais cru : pour un membre
--     connecte, `orders.pay` doit etre detenu DANS ce restaurant, et l'auteur
--     est derive de `auth.uid()`, jamais d'un parametre ;
--   - moyen de paiement connu (meme liste que `orders_payment_method_check`) ;
--   - commande annulee ou offerte refusee ;
--   - plafond au solde du (`payments_bound_balance`), net lu APRES le verrou ;
--   - rejeu par `client_request_id` (index unique `uq_payments_tenant_client_request_id`).
-- La contrainte differee `trg_paid_exige_registre_*` s'evalue a la validation,
-- avec le role de l'appelant : elle reste un filet.
--
-- ADDITIF : fonctions nouvelles ; `record_refund` garde sa signature et ajoute
-- seulement le recalcul (l'ancien code le refait derriere, sans effet).
--
-- Retour arriere : DROP FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean);
-- puis remettre le corps precedent de record_refund (schema.sql) ;
-- DROP FUNCTION private.recalculer_reglement(uuid, uuid).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Recalcul du reglement depuis le registre
-- ---------------------------------------------------------------------------
-- Meme regle que l'ancien `recompute` TypeScript (payment.queries.ts) :
--   net <= 0 et rembourse > 0 -> refunded ; net <= 0 -> pending ;
--   net < du -> partial ; sinon paid.
-- `paid_at` n'est pose qu'une fois (premier passage a paid). Le moyen inscrit
-- sur la commande est le moyen au plus grand net positif, a egalite le plus
-- recent. Une commande offerte n'est jamais recalculee (`cancel_comp` est le
-- seul chemin de sortie). Appelee sous le verrou pris par l'appelant ; le
-- FOR UPDATE ci-dessous est un no-op dans ce cas et protege un futur appelant.
CREATE OR REPLACE FUNCTION private.recalculer_reglement(p_order_id uuid, p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_o record;
  v_encaisse bigint;
  v_rembourse bigint;
  v_net bigint;
  v_du bigint;
  v_statut text;
  v_moyen text;
  v_fermeture text;
BEGIN
  SELECT o.payment_status, o.paid_at, o.total, o.tip_amount, o.session_id, o.status
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(sum(p.amount) FILTER (WHERE p.status <> 'refunded'), 0),
         coalesce(sum(p.amount) FILTER (WHERE p.status = 'refunded'), 0)
    INTO v_encaisse, v_rembourse
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_net := v_encaisse - v_rembourse;
  v_du := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0);

  IF v_o.payment_status = 'comp' THEN
    RETURN jsonb_build_object('payment_status', 'comp', 'due', v_du, 'net', v_net,
                              'status', v_o.status, 'session_id', v_o.session_id);
  END IF;

  v_statut := CASE
    WHEN v_net <= 0 AND v_rembourse > 0 THEN 'refunded'
    WHEN v_net <= 0 THEN 'pending'
    WHEN v_net < v_du THEN 'partial'
    ELSE 'paid'
  END;

  IF v_statut = 'paid' AND v_o.payment_status IS DISTINCT FROM 'paid' THEN
    SELECT m.method INTO v_moyen
      FROM (
        SELECT p.method,
               sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net,
               max(p.created_at) AS dernier
          FROM public.payments p
         WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id
         GROUP BY p.method
      ) m
     WHERE m.net > 0
       AND m.method IN ('cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money')
     ORDER BY m.net DESC, m.dernier DESC
     LIMIT 1;
  END IF;

  IF v_statut IS DISTINCT FROM v_o.payment_status OR v_moyen IS NOT NULL THEN
    UPDATE public.orders o
       SET payment_status = v_statut,
           paid_at = CASE WHEN v_statut = 'paid' AND o.paid_at IS NULL THEN now() ELSE o.paid_at END,
           payment_method = coalesce(v_moyen, o.payment_method)
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  -- Table liberee quand tout est solde et servi (meme fonction, meme verrou que
  -- la creation de commande). Delai "payee jamais servie" : 2 heures, la valeur
  -- de STALE_PAID_ORDER_MS (order-lifecycle.ts).
  IF v_statut = 'paid' AND v_o.session_id IS NOT NULL THEN
    v_fermeture := public.close_table_session_if_settled(
      v_o.session_id, p_tenant_id, now() - interval '2 hours', true);
  END IF;

  RETURN jsonb_build_object('payment_status', v_statut, 'due', v_du, 'net', v_net,
                            'status', v_o.status, 'session_id', v_o.session_id,
                            'session_closed', v_fermeture = 'closed');
END;
$function$;
REVOKE ALL ON FUNCTION private.recalculer_reglement(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. record_tender : LE chemin d'encaissement
-- ---------------------------------------------------------------------------
-- p_amount NULL = le solde restant (chemin caisse). p_require_pending = true
-- (caisse) : on n'encaisse QUE une commande encore 'pending' ; une commande
-- deja payee en partie ou autrement reglee n'est pas touchee (inserted false),
-- pour qu'un rejeu ne solde jamais a sa place ce qu'un autre geste a commence.
-- Reponse jsonb : inserted (bool), payment_id, payment_status, due, net,
-- status, session_id.
CREATE OR REPLACE FUNCTION public.record_tender(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount bigint DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_require_pending boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_auteur uuid;
  v_o record;
  v_net bigint;
  v_reste bigint;
  v_montant bigint;
  v_payment_id uuid;
BEGIN
  -- (1) Appartenance : 42501 si l'appelant n'est pas membre du restaurant.
  PERFORM public.assert_tenant_member(p_tenant_id);

  -- (2) Droit et auteur. Le role service (route caisse) a deja verifie la
  -- session et le droit ; il agit au nom d'un membre qu'il nomme.
  IF auth.role() = 'service_role' OR public.is_super_admin() THEN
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

  -- (4) Verrou de la commande : serialise tous les mouvements de caisse.
  SELECT o.status, o.payment_status, o.total, o.tip_amount
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  -- (5) Rejeu : meme cle = meme versement, aucun second mouvement de caisse.
  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id INTO v_payment_id
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    IF FOUND THEN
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
  IF coalesce(p_require_pending, false) AND v_o.payment_status IS DISTINCT FROM 'pending' THEN
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;

  -- (6) Plafond au solde du, net lu APRES le verrou.
  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_reste := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0) - v_net;
  v_montant := coalesce(p_amount, v_reste);

  IF p_amount IS NULL AND v_montant <= 0 THEN
    -- "Encaisser le solde" d'une commande deja soldee : rien a faire.
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', NULL);
  END IF;
  IF v_montant > v_reste THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  -- (7) Versement. La devise est posee par trg_payments_devise.
  BEGIN
    INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
    VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur, p_client_request_id)
    RETURNING id INTO v_payment_id;
  EXCEPTION WHEN unique_violation THEN
    -- Meme cle deja posee par un appel concurrent sur une AUTRE commande : le
    -- verrou de commande ne les serialise pas. C'est un rejeu.
    IF p_client_request_id IS NULL THEN
      RAISE;
    END IF;
    SELECT p.id INTO v_payment_id
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
           || jsonb_build_object('inserted', false, 'payment_id', v_payment_id);
  END;

  -- (8) Statut, paid_at, moyen, table : dans la meme transaction.
  RETURN private.recalculer_reglement(p_order_id, p_tenant_id)
         || jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. record_refund : meme corps, plus le recalcul dans la transaction
-- ---------------------------------------------------------------------------
-- Corps recopie de l'instantane (20261109200000_argent_orders_pay.sql), seule
-- la fin change : `private.recalculer_reglement` avant le RETURN.
CREATE OR REPLACE FUNCTION public.record_refund(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount numeric,
  p_method text,
  p_created_by uuid DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $function$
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

  -- Nouveau : statut recalcule dans la meme transaction (lot commandes).
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$function$;

COMMIT;

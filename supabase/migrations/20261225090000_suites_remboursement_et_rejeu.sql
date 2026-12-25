-- Suites d'un remboursement et rejeu d'un geste de caisse (D1, D6, D7 du
-- controle de la caisse du 2026-12-24). Trois fonctions, aucune ligne changee.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION "private"."recalculer_reglement"("p_order_id" "uuid", "p_tenant_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_o record;
  v_encaisse bigint;
  v_rembourse bigint;
  v_net bigint;
  v_du bigint;
  v_statut text;
  v_moyen text;
  v_fermeture text;
  v_lignes integer;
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
         coalesce(sum(p.amount) FILTER (WHERE p.status = 'refunded'), 0),
         count(*) FILTER (WHERE p.status <> 'refunded')
    INTO v_encaisse, v_rembourse, v_lignes
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_net := v_encaisse - v_rembourse;
  v_du := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0);

  IF v_o.payment_status = 'comp' THEN
    RETURN jsonb_build_object('payment_status', 'comp', 'due', v_du, 'net', v_net,
                              'status', v_o.status, 'session_id', v_o.session_id);
  END IF;

  -- Du nul : une commande a 0 soldee par sa ligne a 0 est payee.
  v_statut := CASE
    WHEN v_du = 0 AND v_lignes > 0 AND v_rembourse = 0 THEN 'paid'
    -- D1 : `refunded` = une note SOLDEE puis rendue, ou annulee. Un acompte
    -- rendu en entier laisse la note due : elle redevient `pending`, donc reste
    -- dans "A encaisser" et garde sa table.
    WHEN v_net <= 0 AND v_rembourse > 0
         AND (v_o.paid_at IS NOT NULL OR v_o.payment_status IN ('paid', 'refunded')
              OR v_o.status = 'cancelled') THEN 'refunded'
    WHEN v_net <= 0 THEN 'pending'
    -- Un remboursement ne rouvre jamais une note soldee (constat M5) : une
    -- note `paid` remboursee en partie reste `paid`, remboursement trace.
    WHEN v_net < v_du AND NOT (v_o.payment_status = 'paid' AND v_rembourse > 0) THEN 'partial'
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
       AND m.method IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money')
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
$$;

CREATE OR REPLACE FUNCTION "public"."record_refund"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_amount" numeric, "p_method" "text", "p_created_by" "uuid" DEFAULT NULL::"uuid", "p_client_request_id" "uuid" DEFAULT NULL::"uuid", "p_autorisation" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_total      numeric;
  v_tip        numeric;
  v_net        numeric;
  v_payment_id uuid;
  v_actor      uuid;
  v_entier     boolean;
  v_meme_geste boolean;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero'
      USING ERRCODE = 'check_violation';
  END IF;

  IF auth.role() = 'service_role' OR private.super_admin_code_recent() THEN
    v_actor := p_created_by;
    v_entier := true;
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
    v_entier := public.has_tenant_write_permission(p_tenant_id, 'orders.refund');
  END IF;

  SELECT o.total, COALESCE(o.tip_amount, 0)
    INTO v_total, v_tip
  FROM public.orders AS o
  WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'no_data_found';
  END IF;

  -- Idempotence sous le verrou de la commande (D7 : cherchee avant lui, deux
  -- appuis simultanes la manquaient tous les deux et le second finissait en
  -- erreur de cle dupliquee), AVANT l'autorisation, a usage unique.
  -- Pour le niveau borne, seul un rejeu de SON propre
  -- remboursement de CETTE commande est rendu (aucune autre ligne n'est
  -- revelee) ; sinon on continue, et la consommation juge l'autorisation.
  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id, (p.order_id = p_order_id AND p.status = 'refunded'
                  AND p.amount = p_amount::bigint AND p.method = p_method)
      INTO v_payment_id, v_meme_geste
    FROM public.payments AS p
    WHERE p.tenant_id = p_tenant_id
      AND p.client_request_id = p_client_request_id
      AND (v_entier
           OR (p.order_id = p_order_id AND p.status = 'refunded' AND p.created_by = v_actor));
    IF FOUND THEN
      -- Montant compare tel qu'il est inscrit (payments.amount est entier).
      -- D6 : cle deja servie pour un autre geste. Repondre "fait" cacherait que
      -- ce remboursement-ci n'est pas inscrit.
      IF v_meme_geste IS NOT TRUE THEN
        RAISE EXCEPTION 'Cle de remboursement deja utilisee pour un autre geste'
          USING ERRCODE = '22023', HINT = 'cle_autre_geste';
      END IF;
      RETURN v_payment_id;
    END IF;
  END IF;

  IF NOT v_entier THEN
    IF p_autorisation IS NULL
       OR private.consommer_autorisation(p_autorisation, 'refund', p_tenant_id, p_order_id,
                                         NULL, ceil(p_amount)::bigint) IS NULL THEN
      RAISE EXCEPTION 'access denied: refund requires the refund permission or a manager validation'
        USING ERRCODE = '42501', HINT = 'remboursement_exige_validation';
    END IF;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
  FROM public.payments AS p
  WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;

  IF p_amount > v_net THEN
    RAISE EXCEPTION 'Le montant du remboursement depasse le montant encaisse'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, p_amount, p_method, 'refunded', v_actor, p_client_request_id)
  RETURNING id INTO v_payment_id;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    UPDATE public.orders AS o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."record_tender"("p_order_id" "uuid", "p_tenant_id" "uuid", "p_amount" bigint DEFAULT NULL::bigint, "p_method" "text" DEFAULT NULL::"text", "p_client_request_id" "uuid" DEFAULT NULL::"uuid", "p_created_by" "uuid" DEFAULT NULL::"uuid", "p_require_pending" boolean DEFAULT false, "p_tip_ajout" bigint DEFAULT 0, "p_reference" "text" DEFAULT NULL::"text", "p_cash_tendered" bigint DEFAULT NULL::bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
DECLARE
  v_service boolean := auth.role() = 'service_role';
  v_auteur uuid;
  v_o record;
  v_net bigint;
  v_reste bigint;
  v_montant bigint;
  v_payment_id uuid;
  v_cle_commande uuid;
  v_meme_geste boolean;
  v_etat jsonb;
  v_reference text;
  v_remis bigint;
BEGIN
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF v_service OR private.super_admin_code_recent() THEN
    IF p_created_by IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.admin_users a
       WHERE a.id = p_created_by AND a.tenant_id = p_tenant_id
         AND a.is_active IS TRUE AND a.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Auteur inconnu pour ce restaurant' USING ERRCODE = '22023';
    END IF;
    -- Cle de service (route de caisse) : l'auteur est OBLIGATOIRE et doit
    -- pouvoir encaisser. La route le nomme toujours ; sans cette regle, un
    -- appel de service sans auteur, ou au nom d'un membre sans `orders.pay`,
    -- inscrivait un paiement que personne n'avait le droit de prendre.
    IF v_service AND (p_created_by IS NULL
                      OR private.niveau_droit_membre(p_created_by, 'orders.pay') IS NULL) THEN
      RAISE EXCEPTION 'Encaissement sans auteur autorise' USING ERRCODE = '42501';
    END IF;
    IF p_created_by IS NOT NULL
       AND private.niveau_droit_membre(p_created_by, 'orders.pay') = 'limited'
       AND NOT coalesce(p_method = ANY (private.moyens_compte_marchand()), false) THEN
      RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
        USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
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
    IF NOT private.peut_encaisser(p_tenant_id, p_method) THEN
      IF public.tenant_permission_level(p_tenant_id, 'orders.pay') = 'limited' THEN
        RAISE EXCEPTION 'Ce poste n''encaisse que le mobile money'
          USING ERRCODE = '42501', HINT = 'moyen_non_autorise';
      END IF;
      RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_method IS NULL
     OR p_method NOT IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu' USING ERRCODE = '22023', HINT = 'payments_moyen_inconnu';
  END IF;
  -- Reference de la transaction : ignoree pour les especes (rien a rapprocher)
  -- et la carte (decision du 2026-12-12 : le service carte sera connecte, pas
  -- de saisie a la main), obligatoire pour le mobile money, au format de
  -- payments_reference_format.
  IF p_method IN ('cash', 'card') THEN
    v_reference := NULL;
  ELSE
    v_reference := nullif(btrim(coalesce(p_reference, '')), '');
    IF v_reference IS NULL THEN
      RAISE EXCEPTION 'Numero de reference de la transaction requis'
        USING ERRCODE = '22023', HINT = 'reference_manquante';
    END IF;
    IF v_reference !~ '^[A-Za-z0-9._/-]{4,64}$' THEN
      RAISE EXCEPTION 'Numero de reference invalide'
        USING ERRCODE = '22023', HINT = 'reference_invalide';
    END IF;
  END IF;
  IF p_amount IS NOT NULL AND p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_tip_ajout, 0) < 0 THEN
    RAISE EXCEPTION 'Pourboire negatif' USING ERRCODE = '22023';
  END IF;

  SELECT o.status, o.payment_status, o.total, o.tip_amount, o.display_currency
    INTO v_o
    FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT p.id, p.order_id,
           (p.status = 'completed' AND p.method = p_method
            AND (p_amount IS NULL OR p.amount = p_amount))
      INTO v_payment_id, v_cle_commande, v_meme_geste
      FROM public.payments p
     WHERE p.tenant_id = p_tenant_id AND p.client_request_id = p_client_request_id;
    IF FOUND THEN
      IF v_cle_commande IS DISTINCT FROM p_order_id THEN
        RAISE EXCEPTION 'Cle d''encaissement deja utilisee pour une autre commande'
          USING ERRCODE = '23505', HINT = 'cle_autre_commande';
      END IF;
      -- D6 : cle deja servie avec un autre montant ou un autre moyen. Repondre
      -- "fait" cacherait que ce versement-ci n'est pas inscrit.
      IF v_meme_geste IS NOT TRUE THEN
        RAISE EXCEPTION 'Cle d''encaissement deja utilisee pour un autre geste'
          USING ERRCODE = '22023', HINT = 'cle_autre_geste';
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

  SELECT coalesce(sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
    FROM public.payments p
   WHERE p.order_id = p_order_id AND p.tenant_id = p_tenant_id;
  v_reste := coalesce(v_o.total, 0) + coalesce(v_o.tip_amount, 0) - v_net;
  -- Note soldee : aucun reste, meme apres un remboursement partiel (constat
  -- M5) ; l'argent rendu au client n'est jamais reclame a nouveau.
  IF v_o.payment_status = 'paid'
     AND EXISTS (SELECT 1 FROM public.payments pr WHERE pr.order_id = p_order_id AND pr.tenant_id = p_tenant_id AND pr.status = 'refunded') THEN
    v_reste := 0;
  END IF;
  v_montant := coalesce(p_amount, v_reste);

  IF p_amount IS NULL AND v_montant = 0 AND v_net = 0 AND v_o.payment_status = 'pending' THEN
    IF NOT (v_service OR private.super_admin_code_recent() OR public.has_tenant_money_permission(p_tenant_id)) THEN
      RAISE EXCEPTION 'Solder une commande a 0 exige l''autorite sur l''argent' USING ERRCODE = '42501';
    END IF;
  ELSIF p_amount IS NULL AND v_montant <= 0 THEN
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

  -- Somme remise par le client (especes seulement). Information de recu :
  -- elle ne bloque JAMAIS un encaissement. Hors especes, absente, nulle ou
  -- inferieure au montant reellement encaisse (prix corrige par le serveur,
  -- rejeu tardif) ou au-dessus du plafond (1 000 000 000, comme la contrainte),
  -- elle est ignoree (NULL), jamais une erreur.
  v_remis := CASE WHEN p_method = 'cash' AND p_cash_tendered > 0 AND p_cash_tendered >= v_montant
                       AND p_cash_tendered <= 1000000000
                  THEN p_cash_tendered END;

  -- Doublon de reference : refuse par le declencheur trg_payments_reference_unique
  -- a l'insertion ci-dessous, sous verrou consultatif (section 1). Chaque caisse
  -- ne verrouille que SA commande, puis le verrou de la reference : aucun cycle.
  -- Le rejeu par `client_request_id` est traite plus haut et n'insere rien.
  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by,
                               client_request_id, reference, cash_tendered)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur,
          p_client_request_id, v_reference, v_remis)
  RETURNING id INTO v_payment_id;

  IF NOT v_service THEN
    UPDATE public.orders o SET caisse_at = now()
     WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
  END IF;

  v_etat := private.recalculer_reglement(p_order_id, p_tenant_id);
  IF NOT v_service THEN
    RETURN jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
  END IF;
  RETURN v_etat || jsonb_build_object('inserted', true, 'payment_id', v_payment_id);
END;
$_$;

COMMIT;

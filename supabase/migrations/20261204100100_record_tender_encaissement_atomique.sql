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
-- Retour arriere, dans cet ordre : recreer encaisser_commande(uuid, uuid, text,
-- bigint) de 20261120220000 apres DROP FUNCTION public.encaisser_commande(uuid,
-- uuid, text, bigint, uuid, uuid) ; remettre le corps precedent de record_refund
-- (schema.sql) ; DROP FUNCTION public.record_tender(uuid, uuid, bigint, text,
-- uuid, uuid, boolean, bigint) ; DROP FUNCTION public.recalculer_reglement_commande(uuid,
-- uuid) ; DROP FUNCTION private.recalculer_reglement(uuid, uuid).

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
-- p_amount NULL = le solde restant (caisse, encaisser_commande).
-- p_require_pending = true : on n'encaisse QU'une commande encore 'pending' ;
--   une commande deja payee en partie ou autrement reglee n'est pas touchee
--   (inserted false), pour qu'un rejeu ne solde jamais a sa place ce qu'un autre
--   geste a commence.
-- p_tip_ajout : pourboire AJOUTE a la caisse, pose sous le meme verrou et dans
--   la meme transaction que le versement (seulement sur une commande 'pending',
--   plafond du pourboire obtenu : 1 000 000 en unites majeures, comme
--   MAX_TIP_AMOUNT). Le declencheur de plan (enforce_order_plan_features)
--   s'applique a tous les roles.
-- p_client_request_id : cle d'idempotence. Meme cle sur la MEME commande =
--   rejeu (aucun mouvement) ; meme cle sur une AUTRE commande = conflit (23505).
--
-- REPONSE. Pour le role service (route caisse, deja controlee) : inserted,
-- payment_id, payment_status, due, net, status, session_id. Pour un membre
-- connecte : SEULEMENT inserted et payment_id. Sa lecture de la commande passe
-- par la RLS (fenetre de caisse du lot 2) : la fonction, qui la contourne, ne
-- doit pas lui rendre l'etat d'une commande hors de sa fenetre. Pour la meme
-- raison, un appel qui n'encaisse rien n'ecrit rien pour un membre connecte.
CREATE OR REPLACE FUNCTION public.record_tender(
  p_order_id uuid,
  p_tenant_id uuid,
  p_amount bigint DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_require_pending boolean DEFAULT false,
  p_tip_ajout bigint DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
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
$function$;

REVOKE ALL ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2 ter. Recalcul seul (reparation), role service uniquement
-- ---------------------------------------------------------------------------
-- Commandes HISTORIQUES restees `partial` alors que le registre est solde
-- (avant record_tender, la mise a jour du statut pouvait echouer apres le
-- versement). Cette fonction n'insere JAMAIS rien : elle verrouille la commande
-- et refait son reglement depuis le registre. Elle remplace un appel
-- "encaisser le solde" fonde sur un solde lu HORS verrou (un remboursement
-- concurrent aurait cree un versement fantome). Role service seulement :
-- l'action caisse a deja verifie `orders.pay` et le restaurant.
CREATE OR REPLACE FUNCTION public.recalculer_reglement_commande(p_order_id uuid, p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Recalcul reserve au serveur applicatif' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.orders o
   WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable' USING ERRCODE = 'P0002';
  END IF;
  RETURN private.recalculer_reglement(p_order_id, p_tenant_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.recalculer_reglement_commande(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculer_reglement_commande(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 2 bis. encaisser_commande delegue a record_tender
-- ---------------------------------------------------------------------------
-- "Payer le total" de la caisse (markPaid). Elle portait sa propre bascule et
-- sa propre ligne au registre ; elle n'est plus qu'une enveloppe : le pourboire
-- et le versement du solde passent par record_tender (meme verrou, meme
-- transaction, fermeture de la table en base). SECURITY INVOKER : le refus
-- explicite sans `orders.pay` et la lecture de l'etat restent ceux de
-- l'appelant (RLS). L'ancienne signature a 4 arguments est remplacee (sinon
-- PostgREST repondrait PGRST203, appel ambigu).
DROP FUNCTION IF EXISTS public.encaisser_commande(uuid, uuid, text, bigint);

CREATE OR REPLACE FUNCTION public.encaisser_commande(
  p_order_id uuid,
  p_tenant_id uuid,
  p_method text,
  p_tip_ajout bigint DEFAULT 0,
  p_client_request_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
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

REVOKE ALL ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid)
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

  -- Nouveau : statut recalcule dans la meme transaction (lot commandes), et
  -- marque de caisse pour un membre (l'ancien recalcul applicatif la posait).
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    UPDATE orders SET caisse_at = now() WHERE id = p_order_id AND tenant_id = p_tenant_id;
  END IF;
  PERFORM private.recalculer_reglement(p_order_id, p_tenant_id);

  RETURN v_payment_id;
END;
$function$;

COMMIT;

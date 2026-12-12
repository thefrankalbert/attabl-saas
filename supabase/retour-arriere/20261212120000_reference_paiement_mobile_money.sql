-- Retour arriere de 20261212120000_reference_paiement_mobile_money.sql.
-- A n'appliquer qu'apres le retour du code precedent (il appelle record_tender
-- et encaisser_commande SANS p_reference).
-- Moov Money : le script REFUSE de tourner si une commande ou un versement
-- `moov_money` existe (historique d'argent, a traiter a la main). Il retire
-- `moov_money` des moyens actives des restaurants (un restaurant qui n'avait
-- que lui retombe sur les especes), sinon toute mise a jour ulterieure de ces
-- restaurants buterait sur la contrainte remise a six moyens.
-- References saisies : AVANT la suppression de la colonne, le script les copie
-- (id du versement + reference) dans la table de sauvegarde datee
-- private.sauvegarde_references_paiement_20261211, hors API et fermee aux cles
-- publiques. Donnees de rapprochement comptable : ne la supprimer qu'apres
-- export et accord ecrit du proprietaire.
-- Carte sans reference (decision du proprietaire du 2026-12-12) : rien de
-- particulier a defaire, la contrainte `payments_reference_required` et le
-- corps de record_tender qui portent l'exception carte sont supprimes ou
-- remplaces ci-dessous comme le reste.
-- Corps d'origine recopies de supabase/schema.sql (instantane 20261205210000, identiques depuis 20261205150000).
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE payment_method = 'moov_money')
     OR EXISTS (SELECT 1 FROM public.payments WHERE method = 'moov_money') THEN
    RAISE EXCEPTION 'Retour arriere refuse : des commandes ou versements moov_money existent';
  END IF;
END;
$$;

UPDATE public.tenants
SET enabled_payment_methods = CASE
      WHEN cardinality(array_remove(enabled_payment_methods, 'moov_money')) >= 1
        THEN array_remove(enabled_payment_methods, 'moov_money')
      ELSE ARRAY['cash']::text[]
    END
WHERE 'moov_money' = ANY (enabled_payment_methods);

DROP FUNCTION IF EXISTS public.encaisser_commande(uuid, uuid, text, bigint, uuid, uuid, text);
DROP FUNCTION IF EXISTS public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint, text);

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
  PERFORM public.assert_tenant_member(p_tenant_id);

  IF v_service OR public.is_super_admin() THEN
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
     OR p_method NOT IN ('cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu' USING ERRCODE = '22023', HINT = 'payments_moyen_inconnu';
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
  v_montant := coalesce(p_amount, v_reste);

  IF p_amount IS NULL AND v_montant = 0 AND v_net = 0 AND v_o.payment_status = 'pending' THEN
    IF NOT (v_service OR public.is_super_admin() OR public.has_tenant_money_permission(p_tenant_id)) THEN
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

  INSERT INTO public.payments (tenant_id, order_id, amount, method, status, created_by, client_request_id)
  VALUES (p_tenant_id, p_order_id, v_montant, p_method, 'completed', v_auteur, p_client_request_id)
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
$$;

REVOKE ALL ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tender(uuid, uuid, bigint, text, uuid, uuid, boolean, bigint)
  TO authenticated, service_role;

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
     AND NOT private.peut_encaisser(p_tenant_id, p_method)
  THEN
    RAISE EXCEPTION 'Encaissement non autorise' USING ERRCODE = '42501';
  END IF;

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
$$;

CREATE OR REPLACE FUNCTION "public"."garder_ecriture_registre_paiements"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_order RECORD;
  v_net NUMERIC;
  v_delta NUMERIC;
  v_author UUID;
  v_authority BOOLEAN;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_tenant_write_permission(NEW.tenant_id, 'orders.pay') THEN
    RAISE EXCEPTION 'Enregistrer un paiement exige le droit d''encaisser'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.method IS NULL OR NEW.method NOT IN
     ('cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money') THEN
    RAISE EXCEPTION 'Moyen de paiement inconnu'
      USING ERRCODE = '22023';
  END IF;

  SELECT au.id INTO v_author
  FROM public.admin_users au
  WHERE au.user_id = (SELECT auth.uid())
    AND au.tenant_id = NEW.tenant_id
    AND (au.is_active IS NULL OR au.is_active = true)
    AND au.deleted_at IS NULL
  LIMIT 1;
  NEW.created_by := v_author;
  NEW.created_at := now();

  SELECT o.total, o.tip_amount, o.status, o.payment_status
    INTO v_order
  FROM public.orders o
  WHERE o.id = NEW.order_id AND o.tenant_id = NEW.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable pour ce restaurant'
      USING ERRCODE = '42501';
  END IF;

  v_authority := public.has_tenant_money_permission(NEW.tenant_id);

  IF NOT v_authority THEN
    IF NEW.status IS DISTINCT FROM 'completed' OR NEW.amount <= 0 THEN
      RAISE EXCEPTION 'Rembourser exige l''autorite sur l''argent'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Rejeu: la cle existe deja, l'index unique leve 23505 apres la garde.
  IF NEW.client_request_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.tenant_id = NEW.tenant_id AND p.client_request_id = NEW.client_request_id
  ) THEN
    RETURN NEW;
  END IF;

  -- Valeur signee de la ligne, comme dans le registre: + encaisse, - rembourse.
  v_delta := CASE WHEN NEW.status = 'refunded' THEN -NEW.amount ELSE NEW.amount END;

  IF v_delta > 0 AND (v_order.status = 'cancelled' OR v_order.payment_status = 'comp') THEN
    RAISE EXCEPTION 'Impossible d''encaisser une commande annulee ou offerte'
      USING ERRCODE = '22023';
  END IF;

  -- Net lu APRES le verrou de la commande (FOR UPDATE ci-dessus).
  SELECT COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END), 0)
    INTO v_net
  FROM public.payments p
  WHERE p.order_id = NEW.order_id AND p.tenant_id = NEW.tenant_id;

  IF v_delta < 0 AND -v_delta > v_net THEN
    RAISE EXCEPTION 'Remboursement superieur au montant encaisse'
      USING ERRCODE = '22023', HINT = 'payments_bound_refund';
  END IF;

  IF v_delta > 0
     AND v_delta > (COALESCE(v_order.total, 0) + COALESCE(v_order.tip_amount, 0) - v_net) THEN
    RAISE EXCEPTION 'Montant superieur au solde du'
      USING ERRCODE = '22023', HINT = 'payments_bound_balance';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "private"."moyens_compte_marchand"() RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  SELECT ARRAY['wave', 'orange_money', 'mtn_momo', 'free_money']::text[];
$$;

ALTER TABLE public.tenants
  ALTER COLUMN enabled_payment_methods
  SET DEFAULT ARRAY['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']::text[];

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_enabled_payment_methods_known;
ALTER TABLE public.tenants
  ADD CONSTRAINT tenants_enabled_payment_methods_known
  CHECK (cardinality(enabled_payment_methods) >= 1
         AND enabled_payment_methods <@ ARRAY['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']::text[])
  NOT VALID;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method::text = ANY (ARRAY['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']));

-- Sauvegarde des references avant le DROP COLUMN (voir l'en-tete).
-- Dans un bloc conditionnel : rejoue apres coup (colonne deja supprimee), le
-- script ne doit ni echouer ni ecraser la sauvegarde existante.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'payments'
               AND column_name = 'reference')
     AND to_regclass('private.sauvegarde_references_paiement_20261211') IS NULL THEN
    CREATE TABLE private.sauvegarde_references_paiement_20261211 AS
      SELECT id AS payment_id, reference
      FROM public.payments
      WHERE reference IS NOT NULL;
    REVOKE ALL ON TABLE private.sauvegarde_references_paiement_20261211
      FROM PUBLIC, anon, authenticated;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_reference_unique ON public.payments;
DROP FUNCTION IF EXISTS private.garder_reference_paiement_unique();
DROP INDEX IF EXISTS public.idx_payments_tenant_method_reference_order;
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_reference_required;
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_reference_format;
ALTER TABLE public.payments DROP COLUMN IF EXISTS reference;

COMMIT;

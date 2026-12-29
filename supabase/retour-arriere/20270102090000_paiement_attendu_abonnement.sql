-- Retour arriere de 20270102090000_paiement_attendu_abonnement.sql.
--
-- A lancer APRES le retour du code precedent (la console appelle
-- keep_subscription_open). Refuse de s'executer si un cheque ou un versement a
-- ete enregistre : ces lignes sont des pieces comptables, a traiter d'abord.
-- Les attentes ouvertes sont perdues ; le journal (platform_audit_log) les garde.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.subscription_instalments)
     OR EXISTS (SELECT 1 FROM public.subscription_mm_payments WHERE payment_method = 'check') THEN
    RAISE EXCEPTION 'des cheques ou des versements sont enregistres : retour arriere refuse';
  END IF;
END;
$$;

DROP FUNCTION public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz, uuid[]);

-- Corps d'origine (20261213150000).
CREATE OR REPLACE FUNCTION public.mm_apply_payment(
  p_payment_id uuid,
  p_received bigint,
  p_force boolean,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay public.subscription_mm_payments%ROWTYPE;
  v_t public.tenants%ROWTYPE;
  v_reason text;
  v_base timestamptz;
  v_end timestamptz;
  v_anchor integer;
  v_ts timestamp;
  v_first timestamp;
  v_last integer;
  v_sms public.subscription_mm_sms%ROWTYPE;
  -- Gels qu'un paiement leve. `stripe_unpaid` n'y est pas : la facture Stripe
  -- reste due (double paiement). `refund` y est : payer a nouveau rouvre, comme
  -- une nouvelle souscription Stripe (freeze-reason.ts). Jamais `dispute`.
  v_unfreezable text[] := ARRAY[
    'trial_expired', 'past_due_overdue', 'subscription_deleted', 'refund', 'mobile_money_unpaid'
  ];
  -- Leves SANS personne : seulement les gels nes hors de Stripe. Un gel ne de la
  -- carte peut cacher un litige ouvert ensuite (la cause d'origine est gardee,
  -- dispute.ts) : une personne verifie dans Stripe avant (contre-audit N8).
  v_auto_unfreezable text[] := ARRAY['trial_expired', 'mobile_money_unpaid'];
BEGIN
  SELECT * INTO v_pay FROM public.subscription_mm_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unknown_payment');
  END IF;
  IF v_pay.status NOT IN ('pending', 'needs_review') THEN
    RETURN jsonb_build_object('outcome', 'already_settled', 'status', v_pay.status);
  END IF;

  SELECT * INTO v_t FROM public.tenants WHERE id = v_pay.tenant_id FOR UPDATE;
  IF NOT FOUND OR v_t.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_not_found');
  END IF;
  -- Suspendu par la plateforme, ou litige bancaire en cours : meme une
  -- confirmation manuelle ne rouvre pas (la cause du gel serait effacee).
  IF v_t.suspended_at IS NOT NULL AND p_force THEN
    RETURN jsonb_build_object('outcome', 'tenant_suspended');
  END IF;
  IF v_t.subscription_status = 'frozen' AND v_t.freeze_reason = 'dispute' AND p_force THEN
    RETURN jsonb_build_object('outcome', 'tenant_in_dispute');
  END IF;
  -- Abonnement Stripe encore reference : il faut d'abord le resilier, sinon
  -- Stripe prelevera aussi la periode (contre-audit N4).
  IF v_t.stripe_subscription_id IS NOT NULL AND p_force THEN
    RETURN jsonb_build_object('outcome', 'stripe_still_active');
  END IF;

  IF NOT p_force THEN
    IF v_pay.sms_id IS NOT NULL THEN
      SELECT * INTO v_sms FROM public.subscription_mm_sms WHERE id = v_pay.sms_id;
    END IF;
    v_reason := CASE
      WHEN v_sms.id IS NULL THEN 'sms_absent'
      WHEN v_sms.conflict_at IS NOT NULL THEN 'conflit_numero'
      WHEN v_sms.balance_check = 'mismatch' THEN 'solde_incoherent'
      WHEN v_sms.balance_check <> 'ok' THEN 'solde_inconnu'
      WHEN v_sms.payer_msisdn IS NULL THEN 'payeur_inconnu'
      WHEN NOT (
        right(v_pay.payer_msisdn, length(v_sms.payer_msisdn)) = v_sms.payer_msisdn
        OR right(v_sms.payer_msisdn, length(v_pay.payer_msisdn)) = v_pay.payer_msisdn
      ) OR least(length(v_sms.payer_msisdn), length(v_pay.payer_msisdn)) < 7 THEN 'payeur_different'
      WHEN p_received < v_pay.amount THEN 'montant_insuffisant'
      WHEN p_received > v_pay.amount THEN 'montant_superieur'
      WHEN v_t.suspended_at IS NOT NULL THEN 'restaurant_suspendu'
      WHEN v_t.subscription_status = 'frozen'
           AND NOT (coalesce(v_t.freeze_reason, '') = ANY (v_unfreezable)) THEN 'restaurant_bloque'
      -- Gel ne de la carte, ou restaurant passe par la carte : un litige ouvert
      -- peut se cacher sous une autre cause (dispute.ts la conserve).
      WHEN v_t.subscription_status = 'frozen'
           AND (NOT (v_t.freeze_reason = ANY (v_auto_unfreezable))
                OR v_t.stripe_customer_id IS NOT NULL) THEN 'gel_carte_a_verifier'
      -- Tout abonnement Stripe encore reference, quel que soit son statut : une
      -- facture ouverte pourrait etre reglee une seconde fois.
      WHEN v_t.stripe_subscription_id IS NOT NULL THEN 'abonnement_stripe'
      WHEN v_t.subscription_status = 'active'
           AND v_t.subscription_plan <> v_pay.plan
           AND v_t.subscription_current_period_end > p_now + interval '1 day' THEN 'changement_de_formule'
      ELSE NULL
    END;
    IF v_reason IS NOT NULL THEN
      -- Payeur different : le SMS n'est PAS rattache. Il reste libre pour la
      -- bonne declaration et ne compte jamais comme argent recu pour ce
      -- restaurant (pas de squat d'un SMS d'autrui).
      UPDATE public.subscription_mm_payments
         SET status = 'needs_review', received_amount = p_received, review_reason = v_reason,
             alerted_at = NULL,
             sms_id = CASE WHEN v_reason = 'payeur_different' THEN NULL ELSE sms_id END
       WHERE id = p_payment_id;
      RETURN jsonb_build_object('outcome', 'needs_review', 'reason', v_reason);
    END IF;
  END IF;

  -- Debut de periode : essai en cours = ses jours restants sont conserves ; meme
  -- plan = fin de periode en cours (aucun jour perdu) ; sinon = maintenant.
  v_base := p_now;
  IF v_t.subscription_status = 'trial' AND v_t.trial_ends_at IS NOT NULL THEN
    v_base := greatest(v_base, v_t.trial_ends_at);
  ELSIF v_t.subscription_plan = v_pay.plan AND v_t.subscription_current_period_end IS NOT NULL THEN
    v_base := greatest(v_base, v_t.subscription_current_period_end);
  END IF;

  -- Fin de periode ANCREE sur le jour du premier mois (31 jan -> 28 fev -> 31 mars).
  v_anchor := coalesce(
    (SELECT p.anchor_day FROM public.subscription_mm_payments p
      WHERE p.tenant_id = v_t.id AND p.status = 'applied' AND p.period_end = v_base
      ORDER BY p.created_at DESC LIMIT 1),
    extract(day FROM (v_base AT TIME ZONE 'UTC'))::int
  );
  v_ts := v_base AT TIME ZONE 'UTC';
  v_first := date_trunc('month', v_ts)
    + CASE v_pay.billing_interval WHEN 'yearly' THEN interval '12 months' ELSE interval '1 month' END;
  v_last := extract(day FROM (v_first + interval '1 month' - interval '1 day'))::int;
  v_end := ((v_first::date + (least(v_anchor, v_last) - 1)) + v_ts::time) AT TIME ZONE 'UTC';

  UPDATE public.tenants SET
    subscription_plan = v_pay.plan,
    billing_interval = v_pay.billing_interval,
    subscription_current_period_start = v_base,
    subscription_current_period_end = v_end,
    subscription_status = 'active',
    is_active = true,
    past_due_since = NULL,
    freeze_reason = NULL
  WHERE id = v_t.id;

  UPDATE public.subscription_mm_payments
     SET status = 'applied', received_amount = p_received,
         period_start = v_base, period_end = v_end, anchor_day = v_anchor
   WHERE id = p_payment_id;
  -- Le SMS rapproche est consomme : il ne paiera jamais une autre declaration.
  UPDATE public.subscription_mm_sms SET consumed_by = p_payment_id
   WHERE id = v_pay.sms_id AND consumed_by IS NULL;

  RETURN jsonb_build_object(
    'outcome', 'applied',
    'tenant_id', v_t.id,
    'period_start', v_base,
    'period_end', v_end,
    'unfrozen', v_t.subscription_status = 'frozen'
  );
END;
$$;

-- Corps d'origine (20261214190000).
CREATE OR REPLACE FUNCTION public.manual_activate_subscription(
  p_tenant_id uuid,
  p_plan text,
  p_months integer,
  p_amount bigint,
  p_currency text,
  p_method text,
  p_ref text,
  p_note text,
  p_actor uuid,
  p_actor_email text,
  p_ip text,
  p_user_agent text,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_t public.tenants%ROWTYPE;
  v_prev public.subscription_mm_payments%ROWTYPE;
  v_id uuid;
  v_base timestamptz;
  v_end timestamptz;
  v_anchor integer;
  v_ts timestamp;
  v_first timestamp;
  v_last integer;
  v_interval text;
BEGIN
  IF p_actor IS NULL THEN
    RETURN jsonb_build_object('outcome', 'actor_required');
  END IF;

  SELECT * INTO v_t FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR v_t.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_not_found');
  END IF;

  -- Idempotence : la meme reference rejouee A L'IDENTIQUE pour ce restaurant
  -- ne change rien (double clic, reseau qui rejoue). Meme reference avec
  -- d'autres parametres : erreur explicite, jamais un faux "deja enregistre".
  SELECT * INTO v_prev FROM public.subscription_mm_payments
   WHERE operator = 'manual' AND transaction_ref = p_ref;
  IF FOUND THEN
    IF v_prev.tenant_id = p_tenant_id
       AND (v_prev.plan, v_prev.months, v_prev.amount, v_prev.currency, v_prev.payment_method)
         IS NOT DISTINCT FROM (p_plan, p_months::smallint, p_amount, p_currency, p_method) THEN
      RETURN jsonb_build_object(
        'outcome', 'already_applied',
        'tenant_id', p_tenant_id,
        'period_start', v_prev.period_start,
        'period_end', v_prev.period_end
      );
    END IF;
    IF v_prev.tenant_id = p_tenant_id THEN
      RETURN jsonb_build_object('outcome', 'ref_conflict');
    END IF;
    RETURN jsonb_build_object('outcome', 'ref_used');
  END IF;

  IF v_t.suspended_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_suspended');
  END IF;
  IF v_t.subscription_status = 'frozen' AND v_t.freeze_reason = 'dispute' THEN
    RETURN jsonb_build_object('outcome', 'tenant_in_dispute');
  END IF;
  -- Facture Stripe impayee : elle reste due, une periode manuelle ne l'efface pas.
  IF v_t.subscription_status = 'frozen' AND v_t.freeze_reason = 'stripe_unpaid' THEN
    RETURN jsonb_build_object('outcome', 'tenant_stripe_unpaid');
  END IF;
  -- Abonnement Stripe vivant : Stripe prelevera aussi la periode.
  IF v_t.stripe_subscription_id IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'stripe_still_active');
  END IF;

  -- Debut de la periode, meme regle que mm_apply_payment :
  --   - essai en cours : a la fin de l'essai (les jours d'essai ne sont pas
  --     perdus). La formule payee s'applique TOUT DE SUITE : le statut passe a
  --     'active' et getEffectivePlan ne donne Business que pendant 'trial' ;
  --   - meme formule : a la fin de la periode en cours (prolonger, jamais
  --     raccourcir) ;
  --   - autre formule : maintenant (la nouvelle formule commence aujourd'hui).
  v_base := p_now;
  IF v_t.subscription_status = 'trial' AND v_t.trial_ends_at IS NOT NULL THEN
    v_base := greatest(v_base, v_t.trial_ends_at);
  ELSIF v_t.subscription_plan = p_plan AND v_t.subscription_current_period_end IS NOT NULL THEN
    v_base := greatest(v_base, v_t.subscription_current_period_end);
  END IF;

  -- Fin ANCREE sur le jour du mois (meme calcul que mm_apply_payment).
  v_anchor := coalesce(
    (SELECT p.anchor_day FROM public.subscription_mm_payments p
      WHERE p.tenant_id = v_t.id AND p.status = 'applied' AND p.period_end = v_base
      ORDER BY p.created_at DESC LIMIT 1),
    extract(day FROM (v_base AT TIME ZONE 'UTC'))::int
  );
  v_ts := v_base AT TIME ZONE 'UTC';
  v_first := date_trunc('month', v_ts) + make_interval(months => p_months);
  v_last := extract(day FROM (v_first + interval '1 month' - interval '1 day'))::int;
  v_end := ((v_first::date + (least(v_anchor, v_last) - 1)) + v_ts::time) AT TIME ZONE 'UTC';
  v_interval := CASE WHEN p_months = 12 THEN 'yearly' ELSE 'monthly' END;

  BEGIN
    INSERT INTO public.subscription_mm_payments (
      tenant_id, operator, transaction_ref, plan, billing_interval, amount, currency,
      status, payer_msisdn, decided_by, decided_at, period_start, period_end, anchor_day,
      payment_method, months, note
    ) VALUES (
      v_t.id, 'manual', p_ref, p_plan, v_interval, p_amount, p_currency,
      'applied', NULL, p_actor, p_now, v_base, v_end, v_anchor,
      p_method, p_months, nullif(btrim(coalesce(p_note, '')), '')
    ) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('outcome', 'ref_used');
  END;

  UPDATE public.tenants SET
    subscription_plan = p_plan,
    billing_interval = v_interval,
    subscription_current_period_start = v_base,
    subscription_current_period_end = v_end,
    subscription_status = 'active',
    is_active = true,
    past_due_since = NULL,
    freeze_reason = NULL
  WHERE id = v_t.id;

  INSERT INTO public.platform_audit_log (
    actor_user_id, actor_email, action, target_type, target_id, target_label, tenant_id,
    reason, metadata
  ) VALUES (
    p_actor, p_actor_email, 'subscription_manual_activation', 'subscription_mm_payment', v_id,
    v_t.name, v_t.id, nullif(btrim(coalesce(p_note, '')), ''),
    jsonb_build_object(
      'plan', p_plan,
      'months', p_months,
      'amount', p_amount,
      'currency', p_currency,
      'payment_method', p_method,
      'reference', p_ref,
      'period_start', v_base,
      'period_end', v_end,
      'previous_status', v_t.subscription_status,
      'previous_plan', v_t.subscription_plan,
      'previous_period_end', v_t.subscription_current_period_end,
      'previous_freeze_reason', v_t.freeze_reason,
      'ip_address', p_ip,
      'user_agent', left(p_user_agent, 500)
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'applied',
    'payment_id', v_id,
    'tenant_id', v_t.id,
    'period_start', v_base,
    'period_end', v_end,
    'unfrozen', v_t.subscription_status = 'frozen'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz)
  TO service_role;

DROP FUNCTION public.keep_subscription_open(uuid, integer, text, text, uuid, text, text, text, timestamptz);
DROP FUNCTION public.record_subscription_instalment(uuid, bigint, text, text, text, text, uuid, text, text, text, timestamptz);
DROP FUNCTION public.subscription_period_start(public.tenants, text, integer, timestamptz);
DROP TRIGGER trg_effacer_notes_abonnement ON public.tenants;
DROP FUNCTION public.effacer_notes_abonnement();
DROP TABLE public.subscription_instalments;
DROP TABLE public.subscription_payment_waits;

ALTER TABLE public.subscription_mm_payments DROP CONSTRAINT subscription_mm_payments_manual_check;
ALTER TABLE public.subscription_mm_payments
  ADD CONSTRAINT subscription_mm_payments_manual_check CHECK (
    (operator <> 'manual' AND payment_method IS NULL AND months IS NULL AND note IS NULL)
    OR (
      operator = 'manual'
      AND status = 'applied'
      AND payment_method IN ('cash', 'bank_transfer', 'mobile_money', 'other')
      AND months IN (1, 3, 6, 12)
      AND decided_by IS NOT NULL
      AND (note IS NULL OR length(note) <= 500)
    )
  );

COMMIT;

-- Activation manuelle d'un abonnement par le super administrateur.
--
-- Besoin (proprietaire, 14/12) : des hotels en essai paient en especes, par
-- virement ou par un mobile money autre qu'Orange Money. Le super
-- administrateur enregistre la periode payee depuis la console plateforme.
--
-- Pas de systeme parallele : la periode payee a la main est une ligne
-- `applied` de `subscription_mm_payments` avec `operator = 'manual'`. Elle
-- entre ainsi, sans changement, dans :
--   - mm_renewals_due / mm_mark_reminded (rappels J-7, J-3, J0) ;
--   - mm_freeze_overdue (gel `mobile_money_unpaid` 3 jours apres l'echeance) ;
--   - refuseIfPaidByOrangeMoney (pas de checkout carte pendant la periode) ;
--   - l'ancrage du jour du mois (anchor_day).
--
-- Correction d'une erreur de saisie : aucune annulation automatique (une
-- periode payee ne s'efface pas d'un clic). Ne pas refaire d'activation : une
-- nouvelle activation de la meme formule ajoute des mois, elle ne retire pas
-- une prolongation en trop. Procedure : le responsable technique corrige en
-- SQL, correction tracee dans platform_audit_log.
--
-- Additive : 3 colonnes nullables, contraintes elargies, une fonction.
-- EXECUTE reserve a service_role ; l'action serveur exige le super
-- administrateur avec un code TOTP recent (aal2).
--
-- Rollback (apres suppression des lignes manual) :
--   DELETE FROM public.subscription_mm_payments WHERE operator = 'manual';
--   DROP FUNCTION public.manual_activate_subscription(uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz);
--   ALTER TABLE public.subscription_mm_payments
--     DROP CONSTRAINT subscription_mm_payments_manual_check,
--     DROP CONSTRAINT subscription_mm_payments_operator_check,
--     DROP CONSTRAINT subscription_mm_payments_currency_check,
--     DROP CONSTRAINT subscription_mm_payments_payer_check,
--     DROP COLUMN payment_method, DROP COLUMN months, DROP COLUMN note;
--   ALTER TABLE public.subscription_mm_payments
--     ADD CONSTRAINT subscription_mm_payments_operator_check CHECK (operator IN ('orange_money')),
--     ADD CONSTRAINT subscription_mm_payments_currency_check CHECK (currency IN ('XOF', 'XAF')),
--     ADD CONSTRAINT subscription_mm_payments_payer_check CHECK (payer_msisdn ~ '^[0-9]{8,15}$'),
--     ALTER COLUMN payer_msisdn SET NOT NULL;

BEGIN;

ALTER TABLE public.subscription_mm_payments
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS months smallint,
  ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE public.subscription_mm_payments ALTER COLUMN payer_msisdn DROP NOT NULL;

ALTER TABLE public.subscription_mm_payments
  DROP CONSTRAINT IF EXISTS subscription_mm_payments_operator_check,
  DROP CONSTRAINT IF EXISTS subscription_mm_payments_currency_check,
  DROP CONSTRAINT IF EXISTS subscription_mm_payments_payer_check,
  DROP CONSTRAINT IF EXISTS subscription_mm_payments_manual_check;

ALTER TABLE public.subscription_mm_payments
  ADD CONSTRAINT subscription_mm_payments_operator_check
    CHECK (operator IN ('orange_money', 'manual')),
  -- EUR/USD : seulement un paiement enregistre a la main (virement).
  ADD CONSTRAINT subscription_mm_payments_currency_check
    CHECK (currency IN ('XOF', 'XAF') OR (operator = 'manual' AND currency IN ('EUR', 'USD'))),
  -- Orange Money : numero du payeur obligatoire. Manuel : aucun numero.
  ADD CONSTRAINT subscription_mm_payments_payer_check CHECK (
    (operator = 'orange_money' AND payer_msisdn IS NOT NULL AND payer_msisdn ~ '^[0-9]{8,15}$')
    OR (operator = 'manual' AND payer_msisdn IS NULL)
  ),
  -- Une ligne manuelle est toujours appliquee, decidee par une personne, complete.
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

COMMENT ON COLUMN public.subscription_mm_payments.payment_method IS
  'Paiement enregistre a la main (operator = manual) : cash, bank_transfer, mobile_money, other.';
COMMENT ON COLUMN public.subscription_mm_payments.months IS
  'Paiement enregistre a la main : nombre de mois payes (1, 3, 6 ou 12).';
COMMENT ON COLUMN public.subscription_mm_payments.note IS
  'Paiement enregistre a la main : note interne du super administrateur (jamais lue par le restaurant).';

-- ---------------------------------------------------------------------------
-- Activation manuelle : UNE transaction, verrou du restaurant.
-- ---------------------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.manual_activate_subscription(
  uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manual_activate_subscription(
  uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz
) TO service_role;

COMMIT;

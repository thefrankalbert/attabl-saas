-- Paiement attendu : garder un restaurant ouvert, et faire commencer la periode
-- payee au bon jour.
--
-- Regle du proprietaire (29/12/2026), la MEME pour un paiement enregistre a la
-- main et pour Orange Money (`subscription_period_start`) :
--   - service jamais coupe : la periode commence le jour ou il aurait du
--     s'arreter (fin de l'essai d'origine, fin de la periode payee) ;
--   - service coupe : elle commence le jour ou ATTABL l'a rouvert ;
--   - vaut aussi au RENOUVELLEMENT : une periode payee qui finit peut attendre
--     son paiement. Le restaurant reste actif, avec sa formule ; seul le gel de
--     la nuit attend la date choisie ;
--   - periode encore en cours, meme formule : elle s'ajoute a la suite ;
--   - attente plus longue que la duree payee : la periode serait deja finie, et
--     le client coupe juste apres avoir paye. Elle part alors du paiement, et la
--     console l'annonce avant de confirmer.
-- Avant : les jours d'attente etaient offerts (la periode partait de la fin de
-- l'essai PROLONGE), et un renouvellement en retard mais jamais coupe partait
-- du jour du paiement.
--
-- Contenu :
--   1. subscription_payment_waits : l'attente en cours d'un restaurant ;
--   2. subscription_instalments : les versements recus avant le total ;
--   3. le cheque, comme moyen de paiement ;
--   4. subscription_period_start, reprise par les deux fonctions d'activation ;
--   5. mm_freeze_overdue, qui respecte l'attente ; keep_subscription_open et record_subscription_instalment, journal compris
--      dans la MEME transaction ;
--   6. reprise des attentes ouvertes par la console avant cette migration.
--
-- Additive. L'ancien code continue de marcher : manual_activate_subscription
-- garde ses parametres et en gagne un, facultatif.
--
-- Rollback : supabase/retour-arriere/20270102090000_paiement_attendu_abonnement.sql

BEGIN;
-- Verrou court : `tenants` est lue par toutes les pages, et chaque demande qui
-- arrive attendrait derriere nous. On prend les deux tables d'un coup, 400 ms au
-- plus (moins que la detection d'interblocage, 1 s), dans l'ordre des fonctions de
-- paiement. Occupees : on lache tout, on attend une seconde, on recommence. Au
-- bout de 20 essais, echec sans rien avoir change : relancer.
SET LOCAL lock_timeout = '400ms';
DO $$
BEGIN
  FOR essai IN 1..20 LOOP
    BEGIN
      LOCK TABLE public.subscription_mm_payments IN ACCESS EXCLUSIVE MODE;
      LOCK TABLE public.tenants IN SHARE ROW EXCLUSIVE MODE;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      IF essai = 20 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. L'attente en cours
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_payment_waits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- Jour ou commencera la periode payee (regle en tete de fichier).
  period_start timestamptz NOT NULL,
  -- Fin de l'attente. Essai : egale a tenants.trial_ends_at tant qu'elle vaut.
  until timestamptz NOT NULL,
  -- Renouvellement : la fin de periode payee qu'elle prolonge. L'attente ne vaut
  -- que tant que tenants.subscription_current_period_end n'a pas bouge.
  renews_period_end timestamptz,
  expected_method text NOT NULL,
  note text,
  opened_by uuid,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by_payment uuid REFERENCES public.subscription_mm_payments(id) ON DELETE SET NULL,
  CONSTRAINT subscription_payment_waits_method_check
    CHECK (expected_method IN ('bank_transfer', 'check', 'cash', 'card', 'mobile_money')),
  CONSTRAINT subscription_payment_waits_note_check CHECK (note IS NULL OR length(note) <= 500)
);
-- Une seule attente ouverte par restaurant.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_payment_waits_open_key
  ON public.subscription_payment_waits (tenant_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS subscription_payment_waits_tenant_idx
  ON public.subscription_payment_waits (tenant_id);
CREATE INDEX IF NOT EXISTS subscription_payment_waits_payment_idx
  ON public.subscription_payment_waits (closed_by_payment);
COMMENT ON TABLE public.subscription_payment_waits IS
  'Restaurants gardes ouverts en attendant leur paiement. Lu et ecrit UNIQUEMENT par service_role.';

-- ---------------------------------------------------------------------------
-- 2. Les versements
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_instalments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT : piece comptable, comme subscription_mm_payments.
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  amount bigint NOT NULL,
  currency text NOT NULL,
  payment_method text NOT NULL,
  reference text NOT NULL,
  note text,
  recorded_by uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  -- Rempli quand le total est atteint et la periode enregistree.
  payment_id uuid REFERENCES public.subscription_mm_payments(id) ON DELETE RESTRICT,
  CONSTRAINT subscription_instalments_amount_check CHECK (amount > 0),
  CONSTRAINT subscription_instalments_currency_check
    CHECK (currency IN ('XOF', 'XAF', 'EUR', 'USD')),
  CONSTRAINT subscription_instalments_method_check
    CHECK (payment_method IN ('cash', 'bank_transfer', 'mobile_money', 'check', 'other')),
  CONSTRAINT subscription_instalments_ref_check CHECK (reference ~ '^[A-Z0-9._-]{6,40}$'),
  CONSTRAINT subscription_instalments_note_check CHECK (note IS NULL OR length(note) <= 500),
  CONSTRAINT subscription_instalments_ref_key UNIQUE (reference)
);
CREATE INDEX IF NOT EXISTS subscription_instalments_tenant_idx
  ON public.subscription_instalments (tenant_id);
CREATE INDEX IF NOT EXISTS subscription_instalments_payment_idx
  ON public.subscription_instalments (payment_id);
COMMENT ON TABLE public.subscription_instalments IS
  'Versements recus pour une periode pas encore entierement payee. Lu et ecrit UNIQUEMENT par service_role.';

-- Tables de la plateforme : aucune politique, donc rien pour un restaurant.
ALTER TABLE public.subscription_payment_waits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_instalments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_payment_waits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_instalments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.subscription_payment_waits TO service_role;
GRANT ALL ON TABLE public.subscription_instalments TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Le cheque
-- ---------------------------------------------------------------------------
ALTER TABLE public.subscription_mm_payments
  DROP CONSTRAINT IF EXISTS subscription_mm_payments_manual_check;
ALTER TABLE public.subscription_mm_payments
  ADD CONSTRAINT subscription_mm_payments_manual_check CHECK (
    (operator <> 'manual' AND payment_method IS NULL AND months IS NULL AND note IS NULL)
    OR (
      operator = 'manual'
      AND status = 'applied'
      AND payment_method IN ('cash', 'bank_transfer', 'mobile_money', 'check', 'other')
      AND months IN (1, 3, 6, 12)
      AND decided_by IS NOT NULL
      AND (note IS NULL OR length(note) <= 500)
    )
  );
COMMENT ON COLUMN public.subscription_mm_payments.payment_method IS
  'Paiement enregistre a la main (operator = manual) : cash, bank_transfer, mobile_money, check, other.';

-- ---------------------------------------------------------------------------
-- 4. Debut de la periode payee : UNE regle
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.subscription_period_start(
  p_t public.tenants,
  p_plan text,
  -- Duree payee ; NULL : le debut selon la regle, sans regarder s'il est trop loin.
  p_months integer,
  p_now timestamptz
)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH regle AS (SELECT CASE
    -- Essai qui court : le jour ou il devait finir. S'il a ete prolonge en
    -- attendant le paiement, l'attente garde ce jour (ou celui de la
    -- reouverture). Une attente dont la date n'est plus celle de l'essai ne vaut
    -- plus.
    WHEN p_t.subscription_status = 'trial' AND p_t.trial_ends_at > p_now THEN
      coalesce(
        (SELECT w.period_start FROM public.subscription_payment_waits w
          WHERE w.tenant_id = p_t.id AND w.closed_at IS NULL
            AND w.renews_period_end IS NULL AND w.until = p_t.trial_ends_at),
        p_t.trial_ends_at)
    -- Essai fini : le service est deja coupe, elle commence maintenant.
    WHEN p_t.subscription_status = 'trial' THEN p_now
    -- Periode payee finie et service ouvert : gardee ouverte en attendant le
    -- paiement, le debut que l'attente a note.
    WHEN p_t.subscription_status = 'active'
     AND p_t.subscription_current_period_end <= p_now
     AND EXISTS (SELECT 1 FROM public.subscription_payment_waits w
                  WHERE w.tenant_id = p_t.id AND w.closed_at IS NULL
                    AND w.renews_period_end = p_t.subscription_current_period_end) THEN
      (SELECT w.period_start FROM public.subscription_payment_waits w
        WHERE w.tenant_id = p_t.id AND w.closed_at IS NULL)
    -- Sans attente, mais jamais coupee (delai de grace) : elle repart du jour de
    -- fin, quelle que soit la formule. Seulement si cette fin vient d'un
    -- paiement enregistre : une date ancienne posee autrement ne ferait pas
    -- payer des mois passes.
    WHEN p_t.subscription_status = 'active'
     AND p_t.subscription_current_period_end <= p_now
     AND EXISTS (SELECT 1 FROM public.subscription_mm_payments p
                  WHERE p.tenant_id = p_t.id AND p.status = 'applied'
                    AND p.period_end = p_t.subscription_current_period_end) THEN
      p_t.subscription_current_period_end
    -- Meme formule, periode en cours et service ouvert : a la suite. Autre
    -- formule, ou service coupe (gel, pause, resiliation) : maintenant.
    WHEN p_t.subscription_plan = p_plan AND p_t.subscription_status IN ('active', 'past_due') THEN
      greatest(p_now, p_t.subscription_current_period_end)
    ELSE p_now
  END AS debut)
  SELECT CASE
    WHEN ((debut AT TIME ZONE 'UTC') + make_interval(months => p_months)) AT TIME ZONE 'UTC' <= p_now
      THEN p_now
    ELSE debut
  END FROM regle;
$$;

-- Corps repris de 20261213150000 ; seuls changent le debut de periode et la
-- cloture de l'attente.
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

  v_base := public.subscription_period_start(
    v_t, v_pay.plan, CASE v_pay.billing_interval WHEN 'yearly' THEN 12 ELSE 1 END, p_now);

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
  UPDATE public.subscription_payment_waits SET closed_at = p_now, closed_by_payment = p_payment_id
   WHERE tenant_id = v_t.id AND closed_at IS NULL;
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

-- Un parametre de plus : l'ancienne signature disparait, sinon un appel sans
-- p_instalments serait ambigu.
DROP FUNCTION IF EXISTS public.manual_activate_subscription(
  uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz
);
-- Corps repris de 20261214190000 ; meme changement, plus les versements.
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
  p_now timestamptz DEFAULT now(),
  p_instalments uuid[] DEFAULT NULL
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
  v_count integer;
  v_sum numeric;
BEGIN
  IF p_actor IS NULL THEN
    RETURN jsonb_build_object('outcome', 'actor_required');
  END IF;

  -- Une reference a la fois : un paiement et un versement simultanes, pour deux
  -- restaurants, ne la prennent pas tous les deux.
  PERFORM pg_advisory_xact_lock(hashtextextended('subscription_ref:' || p_ref, 0));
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
      -- Versements encore libres : ils n'ont pas paye cette periode.
      IF EXISTS (SELECT 1 FROM public.subscription_instalments i
                  WHERE i.id = ANY (p_instalments) AND i.payment_id IS DISTINCT FROM v_prev.id) THEN
        RETURN jsonb_build_object('outcome', 'instalments_mismatch');
      END IF;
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

  -- Reference deja donnee a un versement : d'un autre restaurant, ou de
  -- celui-ci sans le compter ici (le meme argent paierait deux periodes).
  IF EXISTS (SELECT 1 FROM public.subscription_instalments i
              WHERE i.reference = p_ref
                AND (i.tenant_id <> p_tenant_id
                     OR NOT (i.id = ANY (coalesce(p_instalments, '{}'))))) THEN
    RETURN jsonb_build_object('outcome', 'ref_used');
  END IF;
  -- Payee en plusieurs versements : ceux de CE restaurant, libres, dans la meme
  -- devise, dont la somme fait exactement le montant enregistre.
  IF cardinality(p_instalments) > 0 THEN
    PERFORM 1 FROM public.subscription_instalments i WHERE i.id = ANY (p_instalments) FOR UPDATE;
    SELECT count(*), sum(i.amount) INTO v_count, v_sum
      FROM public.subscription_instalments i
     WHERE i.id = ANY (p_instalments) AND i.tenant_id = p_tenant_id
       AND i.payment_id IS NULL AND i.currency = p_currency;
    IF v_count <> cardinality(p_instalments) OR v_sum <> p_amount THEN
      RETURN jsonb_build_object('outcome', 'instalments_mismatch');
    END IF;
  END IF;

  v_base := public.subscription_period_start(v_t, p_plan, p_months, p_now);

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

  UPDATE public.subscription_payment_waits SET closed_at = p_now, closed_by_payment = v_id
   WHERE tenant_id = v_t.id AND closed_at IS NULL;
  UPDATE public.subscription_instalments SET payment_id = v_id
   WHERE id = ANY (coalesce(p_instalments, '{}'));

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
      'instalments', to_jsonb(p_instalments),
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

-- Date promise par ATTABL : le restaurant reste ouvert toute cette journee et ne
-- ferme que la nuit suivante, a 02:00 UTC (le gel passe toutes les heures : sans
-- cela il tomberait a l'heure du clic, en plein service). Vaut pour l'attente en
-- cours de CETTE periode, et pour une attente close par un paiement : payer ne
-- fait jamais fermer plus tot que ne pas payer.
CREATE OR REPLACE FUNCTION public.subscription_wait_holds(p_t public.tenants, p_now timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.subscription_payment_waits w
     WHERE w.tenant_id = p_t.id
       AND ((w.closed_at IS NULL AND w.renews_period_end = p_t.subscription_current_period_end)
            OR w.closed_by_payment IS NOT NULL)
       AND p_now < (date_trunc('day', w.until AT TIME ZONE 'UTC') + interval '1 day 2 hours')
                     AT TIME ZONE 'UTC'
  );
$$;
REVOKE ALL ON FUNCTION public.subscription_wait_holds(public.tenants, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- Corps repris de 20261213150000 ; le gel attend la date d'une attente en cours.
CREATE OR REPLACE FUNCTION public.mm_freeze_overdue(
  p_now timestamptz,
  p_grace interval,
  p_pending_grace interval,
  p_limit integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_ids uuid[];
BEGIN
  -- Deux temps : une attente ouverte pendant qu'on prenait les verrous n'est vue
  -- que par un second ordre. En un seul, le gel l'ecrasait en silence.
  SELECT array_agg(due.id) INTO v_ids FROM (
    SELECT t.id
      FROM public.tenants t
     WHERE t.subscription_status = 'active'
       AND t.deleted_at IS NULL
       AND t.stripe_subscription_id IS NULL
       AND t.subscription_current_period_end < p_now - p_grace
       AND (
         EXISTS (
           SELECT 1 FROM public.subscription_mm_payments p
            WHERE p.tenant_id = t.id
              AND p.status = 'applied'
         )
         -- Sans paiement enregistre, une attente echue ferme aussi : la console
         -- l'a annonce.
         OR EXISTS (
           SELECT 1 FROM public.subscription_payment_waits w
            WHERE w.tenant_id = t.id AND w.closed_at IS NULL
              AND w.renews_period_end = t.subscription_current_period_end
         )
       )
       AND NOT public.subscription_wait_holds(t, p_now)
       -- L'argent est arrive (SMS rattache) et attend une personne : jamais de
       -- gel, quel que soit l'age de la declaration (contre-audit N2).
       AND (
         NOT EXISTS (
           SELECT 1 FROM public.subscription_mm_payments p
            WHERE p.tenant_id = t.id
              AND p.status IN ('pending', 'needs_review')
              AND (
                -- SMS rattache, solde VERIFIE, couvrant le montant : l'argent
                -- est la (N2). Un SMS au solde douteux (peut-etre faux) ne
                -- vaut qu'un report, comme une declaration sans SMS.
                (p.sms_id IS NOT NULL AND p.received_amount >= p.amount AND EXISTS (
                   SELECT 1 FROM public.subscription_mm_sms s
                    WHERE s.id = p.sms_id AND s.balance_check = 'ok' AND s.conflict_at IS NULL))
                -- Un seul report, le temps que le SMS arrive ou qu'une personne
                -- tranche : sans SMS, ou SMS au solde douteux qui couvre le
                -- montant. Un envoi insuffisant ne retient jamais rien (R1).
                OR (p.created_at > p_now - p_pending_grace
                    AND (p.sms_id IS NULL OR p.received_amount >= p.amount))
              )
         )
         -- Report deja consomme : apres un refus fait autour de l'echeance (des
         -- p_pending_grace avant), plus aucune declaration ne retient le gel
         -- (contre-audit N6, et R1 : un envoi symbolique ne retient rien).
         OR EXISTS (
           SELECT 1 FROM public.subscription_mm_payments p
            WHERE p.tenant_id = t.id
              AND p.status = 'refused'
              AND p.created_at > t.subscription_current_period_end - p_pending_grace
         )
       )
     ORDER BY t.subscription_current_period_end
     LIMIT p_limit
       FOR UPDATE OF t SKIP LOCKED
  ) due;
  UPDATE public.tenants t
     SET subscription_status = 'frozen', is_active = false, freeze_reason = 'mobile_money_unpaid'
   WHERE t.id = ANY (v_ids)
     AND NOT public.subscription_wait_holds(t, p_now);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Garder ouvert, enregistrer un versement
-- ---------------------------------------------------------------------------
-- Attente, journal et reouverture dans UNE transaction, sous le verrou du
-- restaurant. Essai : la date d'essai avance. Renouvellement : le restaurant
-- reste (ou redevient) actif, formule et dates payees inchangees ; seule
-- l'attente retient le gel. Une prolongation ne raccourcit jamais rien.
CREATE OR REPLACE FUNCTION public.keep_subscription_open(
  p_tenant_id uuid,
  p_days integer,
  p_method text,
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
  v_cut boolean;
  v_renewal boolean;
  v_start timestamptz;
  v_until timestamptz;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF p_actor IS NULL THEN
    RETURN jsonb_build_object('outcome', 'actor_required');
  END IF;
  IF p_days IS NULL OR p_days NOT IN (7, 15, 30) THEN
    RAISE EXCEPTION 'duree inconnue' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT * INTO v_t FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR v_t.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_not_found');
  END IF;
  IF v_t.suspended_at IS NOT NULL
     OR (v_t.subscription_status = 'trial' AND v_t.is_active IS NOT TRUE) THEN
    RETURN jsonb_build_object('outcome', 'tenant_suspended');
  END IF;
  IF v_t.stripe_subscription_id IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'stripe_still_active');
  END IF;
  -- Periode payee qui finit dans 7 jours au plus, ou deja finie. Meme regle que
  -- keepOpenRefusal (src/lib/billing/keep-open.ts).
  v_renewal := coalesce(v_t.subscription_current_period_end IS NOT NULL AND (
    (v_t.subscription_status = 'active' AND v_t.is_active
      AND v_t.subscription_current_period_end <= p_now + interval '7 days')
    OR (v_t.subscription_status = 'frozen' AND v_t.freeze_reason = 'mobile_money_unpaid')
  ), false);
  -- IS NOT TRUE : un gel sans cause connue ne se leve pas.
  IF NOT v_renewal AND (
    (v_t.subscription_status = 'trial' AND v_t.freeze_reason IS NULL)
    OR (v_t.subscription_status = 'frozen' AND v_t.freeze_reason = 'trial_expired')
  ) IS NOT TRUE THEN
    RETURN jsonb_build_object('outcome', 'nothing_to_wait');
  END IF;

  v_cut := v_t.subscription_status = 'frozen'
    OR (NOT v_renewal AND (v_t.trial_ends_at IS NULL OR v_t.trial_ends_at <= p_now));
  -- Coupe : la periode partira d'aujourd'hui. Encore ouvert : meme debut que si
  -- le paiement arrivait maintenant (une seconde prolongation le garde).
  v_start := CASE WHEN v_cut THEN p_now
                  ELSE public.subscription_period_start(v_t, v_t.subscription_plan, NULL, p_now) END;
  -- 23:59 UTC du jour annonce : jamais une coupure a l'heure du clic, en plein
  -- service. Pas minuit, qui s'afficherait comme le lendemain.
  v_until := (date_trunc('day', (p_now + make_interval(days => p_days)) AT TIME ZONE 'UTC')
              + interval '23 hours 59 minutes') AT TIME ZONE 'UTC';
  IF v_renewal THEN
    v_until := greatest(v_until, v_t.subscription_current_period_end,
      (SELECT w.until FROM public.subscription_payment_waits w
        WHERE w.tenant_id = v_t.id AND w.closed_at IS NULL AND NOT v_cut
          AND w.renews_period_end = v_t.subscription_current_period_end));
  ELSIF NOT v_cut THEN
    v_until := greatest(v_until, v_t.trial_ends_at);
  END IF;

  UPDATE public.subscription_payment_waits SET closed_at = p_now
   WHERE tenant_id = v_t.id AND closed_at IS NULL;
  INSERT INTO public.subscription_payment_waits (
    tenant_id, period_start, until, renews_period_end, expected_method, note, opened_by, opened_at
  ) VALUES (
    v_t.id, v_start, v_until,
    CASE WHEN v_renewal THEN v_t.subscription_current_period_end END,
    p_method, v_note, p_actor, p_now
  );

  UPDATE public.tenants
     SET subscription_status = CASE WHEN v_renewal THEN 'active' ELSE 'trial' END,
         is_active = true, freeze_reason = NULL,
         trial_ends_at = CASE WHEN v_renewal THEN trial_ends_at ELSE v_until END
   WHERE id = v_t.id;

  INSERT INTO public.platform_audit_log (
    actor_user_id, actor_email, action, target_type, target_id, target_label, tenant_id,
    reason, metadata
  ) VALUES (
    p_actor, p_actor_email, 'keep_open_tenant', 'tenant', v_t.id,
    v_t.name || ' (' || v_t.slug || ')', v_t.id, v_note,
    jsonb_build_object(
      'expected_method', p_method,
      'days', p_days,
      'reopened_at', p_now,
      'period_start', v_start,
      'previous', jsonb_build_object(
        'subscription_status', v_t.subscription_status,
        'is_active', v_t.is_active,
        'freeze_reason', v_t.freeze_reason,
        'trial_ends_at', v_t.trial_ends_at,
        'subscription_current_period_end', v_t.subscription_current_period_end
      ),
      'next', CASE WHEN v_renewal
        THEN jsonb_build_object('subscription_status', 'active', 'kept_open_until', v_until)
        ELSE jsonb_build_object('subscription_status', 'trial', 'trial_ends_at', v_until) END,
      'ip_address', p_ip,
      'user_agent', left(p_user_agent, 500)
    )
  );

  RETURN jsonb_build_object('outcome', 'kept_open', 'until', v_until, 'period_start', v_start);
END;
$$;

-- Un versement recu ne touche NI l'abonnement NI les dates : la periode payee
-- n'est enregistree qu'une fois, quand le total est atteint
-- (manual_activate_subscription, p_instalments).
CREATE OR REPLACE FUNCTION public.record_subscription_instalment(
  p_tenant_id uuid,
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
  v_prev public.subscription_instalments%ROWTYPE;
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF p_actor IS NULL THEN
    RETURN jsonb_build_object('outcome', 'actor_required');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('subscription_ref:' || p_ref, 0));
  SELECT * INTO v_t FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR v_t.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_not_found');
  END IF;

  -- Meme reference rejouee a l'identique : rien ne change (double clic).
  SELECT * INTO v_prev FROM public.subscription_instalments WHERE reference = p_ref;
  IF FOUND THEN
    IF v_prev.tenant_id = p_tenant_id
       AND (v_prev.amount, v_prev.currency, v_prev.payment_method)
         IS NOT DISTINCT FROM (p_amount, p_currency, p_method) THEN
      RETURN jsonb_build_object('outcome', 'already_recorded', 'instalment_id', v_prev.id);
    END IF;
    RETURN jsonb_build_object('outcome', 'ref_used');
  END IF;
  -- Deja enregistree comme paiement d'une periode entiere.
  IF EXISTS (SELECT 1 FROM public.subscription_mm_payments p
              WHERE p.operator = 'manual' AND p.transaction_ref = p_ref) THEN
    RETURN jsonb_build_object('outcome', 'ref_used');
  END IF;

  BEGIN
    INSERT INTO public.subscription_instalments (
      tenant_id, amount, currency, payment_method, reference, note, recorded_by, received_at
    ) VALUES (v_t.id, p_amount, p_currency, p_method, p_ref, v_note, p_actor, p_now)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('outcome', 'ref_used');
  END;

  INSERT INTO public.platform_audit_log (
    actor_user_id, actor_email, action, target_type, target_id, target_label, tenant_id,
    reason, metadata
  ) VALUES (
    p_actor, p_actor_email, 'subscription_instalment', 'subscription_instalment', v_id,
    v_t.name, v_t.id, v_note,
    jsonb_build_object(
      'amount', p_amount, 'currency', p_currency, 'payment_method', p_method,
      'reference', p_ref, 'ip_address', p_ip, 'user_agent', left(p_user_agent, 500)
    )
  );
  RETURN jsonb_build_object('outcome', 'recorded', 'instalment_id', v_id);
END;
$$;

-- Les notes libres peuvent nommer une personne : elles partent avec les autres
-- donnees personnelles quand anonymize_closed_tenants ferme le dossier. Montants
-- et references restent.
CREATE OR REPLACE FUNCTION public.effacer_notes_abonnement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.subscription_payment_waits SET note = NULL WHERE tenant_id = NEW.id;
  UPDATE public.subscription_instalments SET note = NULL WHERE tenant_id = NEW.id;
  UPDATE public.subscription_mm_payments SET note = NULL
   WHERE tenant_id = NEW.id AND note IS NOT NULL;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.effacer_notes_abonnement() FROM PUBLIC, anon, authenticated;
-- OR REPLACE et non DROP : retirer un declencheur bloquerait aussi les lectures.
CREATE OR REPLACE TRIGGER trg_effacer_notes_abonnement
  AFTER UPDATE OF anonymized_at ON public.tenants
  FOR EACH ROW
  WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL)
  EXECUTE FUNCTION public.effacer_notes_abonnement();

-- Restaurants deja anonymises : meme effacement.
UPDATE public.subscription_mm_payments p SET note = NULL
  FROM public.tenants t
 WHERE t.id = p.tenant_id AND t.anonymized_at IS NOT NULL AND p.note IS NOT NULL;

REVOKE ALL ON FUNCTION public.subscription_period_start(public.tenants, text, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_apply_payment(uuid, bigint, boolean, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manual_activate_subscription(
  uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz, uuid[]
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.keep_subscription_open(
  uuid, integer, text, text, uuid, text, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_subscription_instalment(
  uuid, bigint, text, text, text, text, uuid, text, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manual_activate_subscription(
  uuid, text, integer, bigint, text, text, text, text, uuid, text, text, text, timestamptz, uuid[]
) TO service_role;
GRANT EXECUTE ON FUNCTION public.keep_subscription_open(
  uuid, integer, text, text, uuid, text, text, text, timestamptz
) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_subscription_instalment(
  uuid, bigint, text, text, text, text, uuid, text, text, text, timestamptz
) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Attentes ouvertes par la console avant cette migration
-- ---------------------------------------------------------------------------
-- Le journal garde, pour chaque prolongation, l'etat d'avant et l'heure. On
-- rejoue celles de chaque restaurant dans l'ordre : coupe = la periode part de
-- la reouverture ; encore ouvert = elle garde son debut. Une prolongation notee
-- mais pas faite (`keep_open_tenant_failed` juste apres) ou une ligne incomplete
-- est ignoree : elle ne bloque pas la migration.
DO $$
DECLARE
  r record;
  v_tenant uuid;
  v_start timestamptz;
  v_until timestamptz;
  v_previous timestamptz;
  v_reopened timestamptz;
BEGIN
  FOR r IN
    WITH journal AS (
      SELECT l.*, lead(l.action) OVER (PARTITION BY l.tenant_id ORDER BY l.created_at, l.id) AS suite
        FROM public.platform_audit_log l
       WHERE l.action IN ('keep_open_tenant', 'keep_open_tenant_failed')
    )
    SELECT l.tenant_id, l.metadata, l.reason, l.actor_user_id, t.trial_ends_at,
           lead(l.id) OVER w IS NULL AS last_one
      FROM journal l
      JOIN public.tenants t ON t.id = l.tenant_id
     WHERE l.action = 'keep_open_tenant' AND l.suite IS DISTINCT FROM 'keep_open_tenant_failed'
       AND t.subscription_status = 'trial' AND t.deleted_at IS NULL
       AND l.metadata ->> 'expected_method' IN ('bank_transfer', 'check', 'cash', 'card', 'mobile_money')
       AND pg_input_is_valid(l.metadata ->> 'reopened_at', 'timestamptz')
       AND pg_input_is_valid(l.metadata #>> '{next,trial_ends_at}', 'timestamptz')
       AND pg_input_is_valid(coalesce(l.metadata #>> '{previous,trial_ends_at}', 'now'), 'timestamptz')
    WINDOW w AS (PARTITION BY l.tenant_id ORDER BY l.created_at, l.id)
     ORDER BY l.tenant_id, l.created_at, l.id
  LOOP
    IF v_tenant IS DISTINCT FROM r.tenant_id THEN
      v_tenant := r.tenant_id; v_start := NULL; v_until := NULL;
    END IF;
    v_previous := (r.metadata #>> '{previous,trial_ends_at}')::timestamptz;
    v_reopened := (r.metadata ->> 'reopened_at')::timestamptz;
    IF r.metadata #>> '{previous,subscription_status}' = 'frozen'
       OR v_previous IS NULL OR v_previous <= v_reopened THEN
      v_start := v_reopened;
    ELSIF v_until IS DISTINCT FROM v_previous OR v_start IS NULL THEN
      v_start := v_previous;
    END IF;
    v_until := (r.metadata #>> '{next,trial_ends_at}')::timestamptz;
    IF r.last_one AND v_until = r.trial_ends_at THEN
      INSERT INTO public.subscription_payment_waits (
        tenant_id, period_start, until, expected_method, note, opened_by, opened_at
      ) VALUES (
        r.tenant_id, v_start, v_until, r.metadata ->> 'expected_method', left(r.reason, 500),
        r.actor_user_id, v_reopened
      ) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

COMMIT;

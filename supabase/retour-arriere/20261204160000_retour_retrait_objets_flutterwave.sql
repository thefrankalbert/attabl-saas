-- Retour arriere de 20261204160000_retrait_objets_flutterwave.sql.
--
-- Recree, VIDES, les deux tables Flutterwave (index, contraintes, politiques RLS,
-- droits) et les trois fonctions, a l'identique de supabase/schema.sql d'avant
-- le retrait (extrait par programme, pas recopie a la main).
--
-- NON REVERSIBLE sur les donnees : les comptes etaient a 0 en production le
-- 2026-12-04, il n'y a rien a restaurer. Les pulsations de cron supprimees
-- (flutterwave-reconcile, flutterwave-renewals) se recreent d'elles-memes au
-- premier passage d'un cron, qui n'existe plus : rien a faire.
-- ORDRE : ce fichier d'abord, PUIS seulement un eventuel retour du code (PR #526).

BEGIN;

CREATE TABLE "public"."flutterwave_anomalies" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid",
    "payment_id" "uuid",
    "flw_transaction_id" bigint NOT NULL,
    "tx_ref" "text",
    "kind" "text" NOT NULL,
    "reason" "text" NOT NULL,
    "amount" numeric,
    "currency" "text",
    "detected_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "resolved_at" timestamp with time zone,
    "resolution_note" "text",
    CONSTRAINT "flutterwave_anomalies_amount_check" CHECK ((("amount" IS NULL) OR ("amount" >= (0)::numeric))),
    CONSTRAINT "flutterwave_anomalies_kind_check" CHECK (("kind" = ANY (ARRAY['refund_due'::"text", 'provider_mismatch'::"text", 'paid_period_not_active'::"text"]))),
    CONSTRAINT "flutterwave_anomalies_reason_check" CHECK ((("length"("reason") >= 1) AND ("length"("reason") <= 200)))
);
ALTER TABLE "public"."flutterwave_anomalies" OWNER TO "postgres";
CREATE TABLE "public"."flutterwave_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tenant_id" "uuid" NOT NULL,
    "tx_ref" "text" NOT NULL,
    "flw_transaction_id" bigint,
    "plan" "text" NOT NULL,
    "billing_interval" "text" NOT NULL,
    "amount" bigint NOT NULL,
    "currency" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "payment_link" "text",
    "period_start" timestamp with time zone,
    "period_end" timestamp with time zone,
    "reminder_d7_at" timestamp with time zone,
    "reminder_d1_at" timestamp with time zone,
    "anchor_day" smallint,
    "last_checked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "flutterwave_payments_amount_check" CHECK (("amount" > 0)),
    CONSTRAINT "flutterwave_payments_currency_check" CHECK (("currency" = ANY (ARRAY['XOF'::"text", 'XAF'::"text"]))),
    CONSTRAINT "flutterwave_payments_etat_complet" CHECK (((("status" = 'pending'::"text") AND ("flw_transaction_id" IS NULL) AND ("period_start" IS NULL) AND ("period_end" IS NULL)) OR (("status" = 'successful'::"text") AND ("flw_transaction_id" IS NOT NULL) AND ("period_start" IS NOT NULL) AND ("period_end" IS NOT NULL)) OR (("status" ~~ 'rejected\_%'::"text") AND ("flw_transaction_id" IS NOT NULL) AND ("period_start" IS NULL) AND ("period_end" IS NULL)))),
    CONSTRAINT "flutterwave_payments_interval_check" CHECK (("billing_interval" = ANY (ARRAY['monthly'::"text", 'yearly'::"text"]))),
    CONSTRAINT "flutterwave_payments_plan_check" CHECK (("plan" = ANY (ARRAY['starter'::"text", 'pro'::"text", 'business'::"text"]))),
    CONSTRAINT "flutterwave_payments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'successful'::"text", 'rejected_conflict'::"text", 'rejected_plan_change'::"text", 'rejected_expired'::"text", 'rejected_blocked'::"text"])))
);
ALTER TABLE "public"."flutterwave_payments" OWNER TO "postgres";
COMMENT ON TABLE "public"."flutterwave_anomalies" IS 'Anomalies d encaissement Flutterwave (remboursements dus, ecarts avec le prestataire). Ecrit par service_role, lu par le super administrateur seulement.';
COMMENT ON TABLE "public"."flutterwave_payments" IS 'Registre des paiements d abonnement Flutterwave (mobile money, carte). Une ligne par tentative, creee avant l appel a Flutterwave avec le prix attendu. Ecrit UNIQUEMENT par service_role.';
ALTER TABLE ONLY "public"."flutterwave_anomalies"
    ADD CONSTRAINT "flutterwave_anomalies_pkey" PRIMARY KEY ("id");
ALTER TABLE ONLY "public"."flutterwave_anomalies"
    ADD CONSTRAINT "flutterwave_anomalies_unique" UNIQUE ("flw_transaction_id", "kind");
ALTER TABLE ONLY "public"."flutterwave_payments"
    ADD CONSTRAINT "flutterwave_payments_flw_transaction_id_key" UNIQUE ("flw_transaction_id");
ALTER TABLE ONLY "public"."flutterwave_payments"
    ADD CONSTRAINT "flutterwave_payments_pkey" PRIMARY KEY ("id");
ALTER TABLE ONLY "public"."flutterwave_payments"
    ADD CONSTRAINT "flutterwave_payments_tx_ref_key" UNIQUE ("tx_ref");
CREATE INDEX "flutterwave_anomalies_non_resolues_idx" ON "public"."flutterwave_anomalies" USING "btree" ("detected_at") WHERE ("resolved_at" IS NULL);
CREATE INDEX "flutterwave_anomalies_payment_id_idx" ON "public"."flutterwave_anomalies" USING "btree" ("payment_id");
CREATE INDEX "flutterwave_anomalies_tenant_id_idx" ON "public"."flutterwave_anomalies" USING "btree" ("tenant_id");
CREATE INDEX "flutterwave_payments_tenant_status_period_idx" ON "public"."flutterwave_payments" USING "btree" ("tenant_id", "status", "period_end");
ALTER TABLE ONLY "public"."flutterwave_anomalies"
    ADD CONSTRAINT "flutterwave_anomalies_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "public"."flutterwave_payments"("id") ON DELETE SET NULL;
ALTER TABLE ONLY "public"."flutterwave_anomalies"
    ADD CONSTRAINT "flutterwave_anomalies_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE SET NULL;
ALTER TABLE ONLY "public"."flutterwave_payments"
    ADD CONSTRAINT "flutterwave_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE CASCADE;
ALTER TABLE "public"."flutterwave_anomalies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."flutterwave_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Proprietaires et admins lisent les paiements Flutterwave" ON "public"."flutterwave_payments" FOR SELECT TO "authenticated" USING (("tenant_id" = ANY (( SELECT "public"."tenants_avec_droit"('billing.manage'::"text", 'limited'::"text") AS "tenants_avec_droit")::"uuid"[])));
CREATE POLICY "Super admin: lecture des anomalies Flutterwave" ON "public"."flutterwave_anomalies" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_super_admin"() AS "is_super_admin"));
CREATE FUNCTION "public"."apply_flutterwave_payment"("p_payment_id" "uuid", "p_flw_transaction_id" bigint, "p_paid_amount" bigint, "p_current_price" bigint, "p_stripe_live" boolean, "p_now" timestamp with time zone DEFAULT "now"()) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_pay public.flutterwave_payments%ROWTYPE;
  v_t public.tenants%ROWTYPE;
  v_base timestamptz;
  v_end timestamptz;
  v_anchor integer;
  v_ts timestamp;
  v_first timestamp;
  v_last integer;
  v_unfreezable text[] := ARRAY[
    'trial_expired', 'past_due_overdue', 'stripe_unpaid',
    'subscription_deleted', 'refund', 'flutterwave_unpaid'
  ];
BEGIN
  SELECT * INTO v_pay FROM public.flutterwave_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unknown_payment');
  END IF;
  IF v_pay.status <> 'pending' THEN
    -- Meme transaction rejouee: doublon ordinaire. Une AUTRE transaction sur une
    -- tentative deja reglee: argent pris, rien a appliquer, remboursement a faire.
    IF v_pay.flw_transaction_id = p_flw_transaction_id THEN
      RETURN jsonb_build_object('outcome', 'duplicate');
    END IF;
    RETURN jsonb_build_object('outcome', 'already_settled_by_other_transaction');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.flutterwave_payments
     WHERE flw_transaction_id = p_flw_transaction_id AND id <> p_payment_id
  ) THEN
    RETURN jsonb_build_object('outcome', 'duplicate');
  END IF;
  SELECT * INTO v_t FROM public.tenants WHERE id = v_pay.tenant_id FOR UPDATE;
  IF NOT FOUND OR v_t.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'tenant_not_found');
  END IF;
  -- Un abonnement Stripe vivant: on n'encaisse pas deux fois la meme periode.
  IF p_stripe_live OR (
    v_t.stripe_subscription_id IS NOT NULL
    AND v_t.subscription_status IN ('trial', 'active', 'past_due')
  ) THEN
    UPDATE public.flutterwave_payments
       SET status = 'rejected_conflict', flw_transaction_id = p_flw_transaction_id
     WHERE id = p_payment_id;
    RETURN jsonb_build_object('outcome', 'rejected_conflict');
  END IF;
  -- Autre plan alors que plus d'un jour reste a courir: refuse (changement a l'echeance).
  IF v_t.subscription_status = 'active'
     AND v_t.subscription_plan <> v_pay.plan
     AND v_t.subscription_current_period_end > p_now + interval '1 day' THEN
    UPDATE public.flutterwave_payments
       SET status = 'rejected_plan_change', flw_transaction_id = p_flw_transaction_id
     WHERE id = p_payment_id;
    RETURN jsonb_build_object('outcome', 'rejected_plan_change');
  END IF;
  -- Tentative expiree: un paiement tardif doit couvrir le prix actuel.
  IF v_pay.created_at < p_now - interval '7 days' AND p_paid_amount < p_current_price THEN
    UPDATE public.flutterwave_payments
       SET status = 'rejected_expired', flw_transaction_id = p_flw_transaction_id
     WHERE id = p_payment_id;
    RETURN jsonb_build_object('outcome', 'rejected_expired');
  END IF;
  -- Suspendu par le super-admin, ou gele pour une cause qu'un paiement ne leve
  -- pas (litige, cause inconnue): on n'encaisse pas pour un acces qui restera
  -- ferme. L'argent est pris: drapeau de remboursement, rien n'est applique.
  IF v_t.suspended_at IS NOT NULL OR (
    v_t.subscription_status = 'frozen'
    AND NOT (coalesce(v_t.freeze_reason, '') = ANY (v_unfreezable))
  ) THEN
    UPDATE public.flutterwave_payments
       SET status = 'rejected_blocked', flw_transaction_id = p_flw_transaction_id
     WHERE id = p_payment_id;
    RETURN jsonb_build_object('outcome', 'rejected_blocked');
  END IF;
  -- Debut de periode: essai en cours = ses jours restants sont conserves; meme
  -- plan = fin de periode en cours (aucun jour perdu); autre plan (admis
  -- seulement a moins d'un jour de l'echeance, ou sans periode payee) = maintenant.
  v_base := p_now;
  IF v_t.subscription_status = 'trial' AND v_t.trial_ends_at IS NOT NULL THEN
    v_base := greatest(v_base, v_t.trial_ends_at);
  ELSIF v_t.subscription_plan = v_pay.plan AND v_t.subscription_current_period_end IS NOT NULL THEN
    v_base := greatest(v_base, v_t.subscription_current_period_end);
  END IF;
  -- Fin de periode ANCREE sur le jour du premier mois: la periode qui suit une
  -- periode contigue garde son jour d'ancrage (31 jan -> 28 fev -> 31 mars).
  v_anchor := coalesce(
    (SELECT p.anchor_day FROM public.flutterwave_payments p
      WHERE p.tenant_id = v_t.id AND p.status = 'successful' AND p.period_end = v_base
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
    -- L'identifiant Stripe restant ici est celui d'un abonnement MORT (verifie).
    stripe_subscription_id = NULL,
    subscription_status = 'active',
    is_active = true,
    past_due_since = NULL,
    freeze_reason = NULL
  WHERE id = v_t.id;
  UPDATE public.flutterwave_payments
     SET status = 'successful', flw_transaction_id = p_flw_transaction_id,
         period_start = v_base, period_end = v_end, anchor_day = v_anchor
   WHERE id = p_payment_id;
  RETURN jsonb_build_object(
    'outcome', 'applied',
    'period_start', v_base,
    'period_end', v_end,
    'unfrozen', v_t.subscription_status = 'frozen'
  );
END;
$$;
ALTER FUNCTION "public"."apply_flutterwave_payment"("p_payment_id" "uuid", "p_flw_transaction_id" bigint, "p_paid_amount" bigint, "p_current_price" bigint, "p_stripe_live" boolean, "p_now" timestamp with time zone) OWNER TO "postgres";
CREATE FUNCTION "public"."flutterwave_freeze_overdue"("p_now" timestamp with time zone, "p_grace" interval, "p_limit" integer) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_count integer;
BEGIN
  WITH due AS (
    SELECT t.id
      FROM public.tenants t
     WHERE t.subscription_status = 'active'
       AND t.deleted_at IS NULL
       AND t.stripe_subscription_id IS NULL
       AND t.subscription_current_period_end < p_now - p_grace
       AND EXISTS (
         SELECT 1 FROM public.flutterwave_payments p
          WHERE p.tenant_id = t.id
            AND p.status = 'successful'
            AND p.period_end = t.subscription_current_period_end
       )
     ORDER BY t.subscription_current_period_end
     LIMIT p_limit
       FOR UPDATE OF t SKIP LOCKED
  )
  UPDATE public.tenants t
     SET subscription_status = 'frozen', is_active = false, freeze_reason = 'flutterwave_unpaid'
    FROM due
   WHERE t.id = due.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
ALTER FUNCTION "public"."flutterwave_freeze_overdue"("p_now" timestamp with time zone, "p_grace" interval, "p_limit" integer) OWNER TO "postgres";
CREATE FUNCTION "public"."flutterwave_renewals_due"("p_now" timestamp with time zone, "p_limit" integer) RETURNS TABLE("payment_id" "uuid", "tenant_id" "uuid", "plan" "text", "billing_interval" "text", "period_end" timestamp with time zone, "reminder" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT p.id, p.tenant_id, p.plan, p.billing_interval, p.period_end,
         CASE WHEN p.period_end <= p_now + interval '1 day' THEN 'd1' ELSE 'd7' END
    FROM public.flutterwave_payments p
    JOIN public.tenants t ON t.id = p.tenant_id
   WHERE p.status = 'successful'
     AND t.subscription_status = 'active'
     AND t.deleted_at IS NULL
     AND t.suspended_at IS NULL
     AND t.stripe_subscription_id IS NULL
     AND t.currency IN ('XOF', 'XAF')
     AND t.subscription_current_period_end = p.period_end
     AND p.period_end > p_now
     AND p.period_end <= p_now + interval '7 days'
     AND (
       (p.period_end <= p_now + interval '1 day' AND p.reminder_d1_at IS NULL)
       OR (p.period_end > p_now + interval '1 day' AND p.reminder_d7_at IS NULL)
     )
   ORDER BY p.period_end
   LIMIT p_limit;
$$;
ALTER FUNCTION "public"."flutterwave_renewals_due"("p_now" timestamp with time zone, "p_limit" integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."apply_flutterwave_payment"("p_payment_id" "uuid", "p_flw_transaction_id" bigint, "p_paid_amount" bigint, "p_current_price" bigint, "p_stripe_live" boolean, "p_now" timestamp with time zone) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."apply_flutterwave_payment"("p_payment_id" "uuid", "p_flw_transaction_id" bigint, "p_paid_amount" bigint, "p_current_price" bigint, "p_stripe_live" boolean, "p_now" timestamp with time zone) TO "service_role";
REVOKE ALL ON FUNCTION "public"."flutterwave_freeze_overdue"("p_now" timestamp with time zone, "p_grace" interval, "p_limit" integer) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."flutterwave_freeze_overdue"("p_now" timestamp with time zone, "p_grace" interval, "p_limit" integer) TO "service_role";
REVOKE ALL ON FUNCTION "public"."flutterwave_renewals_due"("p_now" timestamp with time zone, "p_limit" integer) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."flutterwave_renewals_due"("p_now" timestamp with time zone, "p_limit" integer) TO "service_role";
REVOKE ALL ON TABLE "public"."flutterwave_anomalies" FROM "anon", "authenticated";
GRANT ALL ON TABLE "public"."flutterwave_anomalies" TO "service_role";
GRANT SELECT ON TABLE "public"."flutterwave_anomalies" TO "authenticated";
REVOKE ALL ON TABLE "public"."flutterwave_payments" FROM "anon", "authenticated";
GRANT ALL ON TABLE "public"."flutterwave_payments" TO "service_role";
GRANT SELECT ON TABLE "public"."flutterwave_payments" TO "authenticated";

COMMIT;

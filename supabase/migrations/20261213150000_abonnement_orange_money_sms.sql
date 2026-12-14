-- Abonnement par Orange Money, verifie AUTOMATIQUEMENT par lecture des SMS.
--
-- Decision du proprietaire du 2026-12-12 (Stripe refuse le Burkina et le
-- Cameroun, aucun prestataire ne couvre l'entite) : le restaurant paie au numero
-- Orange Money d'ATTABL, puis tape le numero de transaction de son SMS. Un
-- telephone Android d'ATTABL (application SMS Gateway for Android) transmet
-- chaque SMS de reception a /api/webhooks/sms-gateway. Le rapprochement
-- declaration <-> SMS prolonge l'abonnement sans intervention humaine. La console
-- plateforme ne traite que les exceptions (montant different, SMS absent, etc.).
--
-- Trois tables, ecrites UNIQUEMENT par service_role :
--   subscription_mm_payments  une ligne par DECLARATION du restaurant
--   subscription_mm_sms       un SMS de reception reconnu (sans le solde)
--   subscription_mm_devices   etat du telephone (dernier signal, dernier SMS)
--
-- Statuts d'une declaration :
--   pending       en attente du SMS
--   applied       SMS trouve, montant suffisant : abonnement prolonge
--   needs_review  argent recu mais decision humaine requise (montant
--                 different, solde incoherent, payeur different, SMS deja
--                 utilise, restaurant bloque, abonnement Stripe, changement de
--                 formule en cours de periode)
--   refused       refusee par le super administrateur
--
-- Les fonctions sont SECURITY DEFINER, search_path vide, EXECUTE retire a
-- PUBLIC, anon et authenticated : seul service_role les appelle. Aucune colonne
-- n'est ajoutee a `tenants` (ses droits sont colonne par colonne).
--
-- Faux SMS (expediteur usurpe) : chaque vrai SMS de reception donne le nouveau
-- solde du compte ATTABL, que le fraudeur ne connait pas. L'application garde le
-- DERNIER solde, chiffre (AES-256-GCM, cle hors base), et verifie
-- "solde precedent + montant = solde annonce" (decision du proprietaire du
-- 2026-12-12). Le resultat est stocke dans `balance_check` ; tout SMS dont le
-- solde n'est pas verifie ('mismatch', 'unknown') part en needs_review. La
-- reference n'avance QUE sur un SMS verifie, ou par la saisie du solde REEL
-- (lu dans l'application Orange Money) par le super administrateur : jamais
-- depuis le solde annonce par un SMS non verifie, meme confirme.
--
-- Rollback :
--   DROP FUNCTION public.mm_freeze_overdue(timestamptz, interval, interval, integer);
--   DROP FUNCTION public.mm_renewals_due(timestamptz, integer);
--   DROP FUNCTION public.mm_mark_reminded(uuid, text, timestamptz, timestamptz);
--   DROP FUNCTION public.mm_set_balance(text, text, uuid, text);
--   DROP FUNCTION public.mm_admin_decide(uuid, text, bigint, text, uuid, text, text[], timestamptz);
--   DROP FUNCTION public.mm_declare(uuid, uuid, text, text, text, bigint, text, text, timestamptz);
--   DROP FUNCTION public.mm_try_match(text, text, timestamptz);
--   DROP FUNCTION public.mm_apply_payment(uuid, bigint, boolean, timestamptz);
--   ALTER TABLE public.subscription_mm_sms DROP CONSTRAINT subscription_mm_sms_consumed_by_fkey;
--   DROP TABLE public.subscription_mm_payments;
--   DROP TABLE public.subscription_mm_sms;
--   DROP TABLE public.subscription_mm_devices;

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_mm_sms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id text NOT NULL,
  operator text NOT NULL,
  sender text NOT NULL,
  transaction_ref text NOT NULL,
  -- Unites entieres : XOF et XAF n'ont pas de decimales.
  amount bigint NOT NULL,
  payer_msisdn text,
  received_at timestamptz NOT NULL,
  -- Texte du SMS dont le SOLDE a ete retire avant stockage.
  body_redacted text NOT NULL,
  -- Continuite du solde : ok = solde precedent + montant = solde annonce ;
  -- mismatch = ecart (faux SMS probable ou SMS manque) ; unknown = aucun solde
  -- de reference ou cle absente. Seul 'ok' permet une application automatique.
  balance_check text NOT NULL DEFAULT 'unknown',
  -- Declaration que ce SMS a payee (rapprochement, ou SMS supplementaire d'un
  -- paiement en plusieurs envois confirme par le super administrateur).
  consumed_by uuid,
  -- Un autre SMS au contenu different est arrive pour ce meme numero : l'un des
  -- deux est faux. Le solde n'est pas declasse (la ligne a pu etre verifiee),
  -- mais ce SMS ne paie plus rien sans une personne (motif conflit_numero).
  conflict_at timestamptz,
  -- Empreinte HMAC du solde lu (jamais le solde) : deux SMS d'un meme numero
  -- qui ne different que par le solde sont aussi un conflit.
  balance_fp text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_mm_sms_balance_check CHECK (balance_check IN ('ok', 'mismatch', 'unknown')),
  CONSTRAINT subscription_mm_sms_operator_check CHECK (operator IN ('orange_money')),
  CONSTRAINT subscription_mm_sms_ref_check CHECK (transaction_ref ~ '^[A-Z0-9._-]{6,40}$'),
  CONSTRAINT subscription_mm_sms_amount_check CHECK (amount > 0),
  CONSTRAINT subscription_mm_sms_ref_key UNIQUE (operator, transaction_ref)
);

COMMENT ON TABLE public.subscription_mm_sms IS
  'SMS de reception Orange Money lus sur le telephone ATTABL (solde retire). Ecrit UNIQUEMENT par service_role.';

CREATE TABLE IF NOT EXISTS public.subscription_mm_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT : pieces comptables a conserver (les restaurants sont supprimes
  -- logiquement via deleted_at).
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  operator text NOT NULL,
  transaction_ref text NOT NULL,
  plan text NOT NULL,
  billing_interval text NOT NULL,
  -- Montant ATTENDU, fixe par le serveur au moment de la declaration.
  amount bigint NOT NULL,
  currency text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  sms_id uuid REFERENCES public.subscription_mm_sms(id) ON DELETE RESTRICT,
  -- Numero d'ou le restaurant dit avoir paye (chiffres seuls), compare a celui
  -- du SMS : un numero de transaction vole ne sert pas a un autre restaurant.
  payer_msisdn text NOT NULL,
  received_amount bigint,
  review_reason text,
  declared_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  anchor_day smallint,
  -- Alerte "SMS non recu" deja envoyee au proprietaire d'ATTABL.
  alerted_at timestamptz,
  -- Rappels de renouvellement envoyes pour la periode que cette ligne a payee.
  reminder_d7_at timestamptz,
  reminder_d3_at timestamptz,
  reminder_d0_at timestamptz,
  -- Echeance du restaurant a laquelle ces rappels se rapportent : une echeance
  -- prolongee a la main remet les rappels a zero (contre-audit N9).
  reminders_for timestamptz,
  -- Raison montree au restaurant : seulement celle d'un refus humain. La raison
  -- technique (review_reason) ne lui est jamais lisible (quelle barriere l'a
  -- arrete ne doit pas se deviner).
  public_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_mm_payments_operator_check CHECK (operator IN ('orange_money')),
  CONSTRAINT subscription_mm_payments_ref_check CHECK (transaction_ref ~ '^[A-Z0-9._-]{6,40}$'),
  CONSTRAINT subscription_mm_payments_plan_check CHECK (plan IN ('starter', 'pro', 'business')),
  CONSTRAINT subscription_mm_payments_interval_check CHECK (billing_interval IN ('monthly', 'yearly')),
  CONSTRAINT subscription_mm_payments_amount_check CHECK (amount > 0),
  CONSTRAINT subscription_mm_payments_currency_check CHECK (currency IN ('XOF', 'XAF')),
  CONSTRAINT subscription_mm_payments_payer_check CHECK (payer_msisdn ~ '^[0-9]{8,15}$'),
  CONSTRAINT subscription_mm_payments_status_check CHECK (
    status IN ('pending', 'applied', 'needs_review', 'refused')
  ),
  -- Pas d'etat intermediaire ambigu : seule une ligne appliquee porte une periode.
  CONSTRAINT subscription_mm_payments_etat_complet CHECK (
    (status = 'applied' AND period_start IS NOT NULL AND period_end IS NOT NULL)
    OR (status <> 'applied' AND period_start IS NULL AND period_end IS NULL)
  )
);

COMMENT ON TABLE public.subscription_mm_payments IS
  'Declarations de paiement d abonnement Orange Money (une ligne par declaration du restaurant). Ecrit UNIQUEMENT par service_role.';

-- Un numero de transaction ne sert qu'une fois (hors declaration refusee).
-- Une declaration au payeur different ne reserve PAS le numero : sinon celui qui
-- declare le numero d'autrui bloquerait le vrai payeur ("deja utilise") jusqu'a
-- la console. Le SMS n'y est jamais rattache (mm_apply_payment).
CREATE UNIQUE INDEX IF NOT EXISTS subscription_mm_payments_ref_uniq
  ON public.subscription_mm_payments (operator, transaction_ref)
  WHERE status <> 'refused'
    AND NOT (status = 'needs_review' AND review_reason IS NOT DISTINCT FROM 'payeur_different');
-- Un SMS ne paie qu'une declaration.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_mm_payments_sms_uniq
  ON public.subscription_mm_payments (sms_id)
  WHERE sms_id IS NOT NULL;
-- Une seule declaration ouverte par restaurant.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_mm_payments_open_uniq
  ON public.subscription_mm_payments (tenant_id)
  WHERE status IN ('pending', 'needs_review');
CREATE INDEX IF NOT EXISTS subscription_mm_payments_tenant_status_idx
  ON public.subscription_mm_payments (tenant_id, status, period_end);

ALTER TABLE public.subscription_mm_sms
  DROP CONSTRAINT IF EXISTS subscription_mm_sms_consumed_by_fkey;
ALTER TABLE public.subscription_mm_sms
  ADD CONSTRAINT subscription_mm_sms_consumed_by_fkey
  FOREIGN KEY (consumed_by) REFERENCES public.subscription_mm_payments(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS subscription_mm_sms_consumed_by_idx
  ON public.subscription_mm_sms (consumed_by);

CREATE TABLE IF NOT EXISTS public.subscription_mm_devices (
  device_id text PRIMARY KEY,
  last_ping_at timestamptz,
  last_sms_at timestamptz,
  -- Alerte "telephone muet" deja envoyee (remise a NULL au signal suivant).
  silent_alerted_at timestamptz,
  -- Solde de reference (dernier SMS verifie, ou solde reel saisi), CHIFFRE par l'application
  -- (AES-256-GCM, cle MOBILE_MONEY_BALANCE_KEY hors base). Jamais en clair.
  balance_enc text,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.subscription_mm_devices IS
  'Etat du telephone qui lit les SMS de paiement. Ecrit UNIQUEMENT par service_role.';

ALTER TABLE public.subscription_mm_sms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_mm_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_mm_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_mm_sms FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_mm_devices FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_mm_payments FROM PUBLIC, anon, authenticated;
-- Lecture par colonnes : ni le super administrateur qui a decide
-- (decided_by), ni le montant d'un SMS rattache ailleurs (received_amount), ni
-- le numero du payeur ne sont exposes au restaurant (contre-audit N13).
GRANT SELECT (id, tenant_id, operator, transaction_ref, plan, billing_interval, amount,
              currency, status, public_reason, period_start, period_end, created_at)
  ON TABLE public.subscription_mm_payments TO authenticated;
GRANT ALL ON TABLE public.subscription_mm_sms TO service_role;
GRANT ALL ON TABLE public.subscription_mm_devices TO service_role;
GRANT ALL ON TABLE public.subscription_mm_payments TO service_role;

-- Lecture : les personnes qui voient la facturation du restaurant (meme droit
-- que la page Abonnement). Aucune politique d'ecriture : service_role seul.
DROP POLICY IF EXISTS "Facturation lit les declarations Orange Money"
  ON public.subscription_mm_payments;
CREATE POLICY "Facturation lit les declarations Orange Money"
  ON public.subscription_mm_payments
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = ANY ((SELECT public.tenants_avec_droit('billing.manage'::text, 'limited'::text))::uuid[])
  );

-- ---------------------------------------------------------------------------
-- 2. Appliquer une declaration : UNE transaction, verrous par ligne.
-- ---------------------------------------------------------------------------
-- Appelee par mm_try_match (rapprochement automatique) et mm_admin_decide
-- (confirmation manuelle, p_force = true). Sans p_force, tout cas douteux passe
-- en needs_review : l'argent est recu, une personne decide.
--
-- ponytail: logique de periode reprise de apply_flutterwave_payment (retiree le
-- 04/12) ; une seule fonction la porte desormais.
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

-- ---------------------------------------------------------------------------
-- 3. Rapprochement automatique declaration <-> SMS
-- ---------------------------------------------------------------------------
-- Appele apres CHAQUE insertion (declaration ou SMS) : l'ordre d'arrivee est
-- indifferent. Les verrous (FOR UPDATE sur la declaration, index unique sur
-- sms_id) empechent un double rapprochement.
CREATE OR REPLACE FUNCTION public.mm_try_match(
  p_operator text,
  p_ref text,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay_id uuid;
  v_late public.subscription_mm_payments%ROWTYPE;
  v_sms public.subscription_mm_sms%ROWTYPE;
BEGIN
  -- Declaration et SMS arrivent par deux transactions : sans ce verrou, chacune
  -- peut ne pas voir l'autre (lignes non validees) et rien ne relance le
  -- rapprochement. La seconde attend la premiere puis relit (READ COMMITTED).
  PERFORM pg_advisory_xact_lock(hashtextextended(p_operator || ':' || p_ref, 0));
  SELECT * INTO v_sms FROM public.subscription_mm_sms
   WHERE operator = p_operator AND transaction_ref = p_ref
   FOR UPDATE;

  SELECT id INTO v_pay_id FROM public.subscription_mm_payments
   WHERE operator = p_operator AND transaction_ref = p_ref AND status = 'pending'
   FOR UPDATE;
  IF NOT FOUND THEN
    -- SMS arrive APRES une confirmation manuelle sans SMS : on le rattache a
    -- cette declaration (il ne sert plus a rien d'autre) et on signale un ecart.
    IF v_sms.id IS NOT NULL AND v_sms.consumed_by IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.subscription_mm_payments WHERE sms_id = v_sms.id
    ) THEN
      SELECT * INTO v_late FROM public.subscription_mm_payments
       WHERE operator = p_operator AND transaction_ref = p_ref
         AND status = 'applied' AND sms_id IS NULL
       FOR UPDATE;
      IF FOUND THEN
        UPDATE public.subscription_mm_payments SET sms_id = v_sms.id WHERE id = v_late.id;
        UPDATE public.subscription_mm_sms SET consumed_by = v_late.id WHERE id = v_sms.id;
        RETURN jsonb_build_object(
          'outcome', 'late_sms',
          'payment_id', v_late.id,
          'amount_differs', v_sms.amount <> v_late.received_amount
        );
      END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'no_declaration');
  END IF;

  IF v_sms.id IS NULL THEN
    RETURN jsonb_build_object('outcome', 'no_sms');
  END IF;

  -- SMS deja consomme, ou lie a une autre declaration (refusee par exemple) :
  -- jamais deux fois le meme argent. Decision humaine, sans lier.
  IF v_sms.consumed_by IS NOT NULL OR EXISTS (
    SELECT 1 FROM public.subscription_mm_payments WHERE sms_id = v_sms.id
  ) THEN
    UPDATE public.subscription_mm_payments
       SET status = 'needs_review', received_amount = v_sms.amount, review_reason = 'sms_deja_utilise',
           alerted_at = NULL
     WHERE id = v_pay_id;
    RETURN jsonb_build_object('outcome', 'needs_review', 'reason', 'sms_deja_utilise',
                              'payment_id', v_pay_id);
  END IF;

  UPDATE public.subscription_mm_payments SET sms_id = v_sms.id WHERE id = v_pay_id;
  RETURN public.mm_apply_payment(v_pay_id, v_sms.amount, false, p_now)
    || jsonb_build_object('payment_id', v_pay_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3 bis. Declaration du restaurant : insertion ET rapprochement atomiques
-- ---------------------------------------------------------------------------
-- Tout ou rien : un echec du rapprochement ne laisse aucune declaration
-- orpheline qui bloquerait le restaurant. Le code applicatif a verifie le
-- membre (billing.manage), le restaurant (non supprime, non suspendu, FCFA) et
-- fixe le montant attendu depuis la grille de prix.
CREATE OR REPLACE FUNCTION public.mm_declare(
  p_tenant_id uuid,
  p_user_id uuid,
  p_ref text,
  p_plan text,
  p_interval text,
  p_amount bigint,
  p_currency text,
  p_payer text,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_constraint text;
BEGIN
  BEGIN
    INSERT INTO public.subscription_mm_payments (
      tenant_id, operator, transaction_ref, plan, billing_interval,
      amount, currency, payer_msisdn, declared_by, created_at
    ) VALUES (
      p_tenant_id, 'orange_money', p_ref, p_plan, p_interval,
      p_amount, p_currency, p_payer, p_user_id, p_now
    ) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RETURN jsonb_build_object('outcome', CASE v_constraint
      WHEN 'subscription_mm_payments_open_uniq' THEN 'already_open'
      ELSE 'ref_used' END);
  END;
  RETURN jsonb_build_object('payment_id', v_id)
    || public.mm_try_match('orange_money', p_ref, p_now)
    || jsonb_build_object('payment_id', v_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Decision manuelle du super administrateur (exceptions uniquement)
-- ---------------------------------------------------------------------------
-- Le code applicatif a verifie le super administrateur (aal2). La decision et
-- sa ligne de journal sont ecrites dans la MEME transaction : aucune
-- prolongation sans auteur. Une raison est exigee pour refuser, et pour
-- confirmer sans SMS ou avec un montant different de l'attendu.
-- p_extra_refs : autres numeros de transaction d'un paiement fait en plusieurs
-- envois. Leurs SMS sont consommes : ils ne paieront rien d'autre.
CREATE OR REPLACE FUNCTION public.mm_admin_decide(
  p_payment_id uuid,
  p_decision text,
  p_received bigint,
  p_reason text,
  p_actor uuid,
  p_actor_email text,
  p_extra_refs text[] DEFAULT '{}',
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay public.subscription_mm_payments%ROWTYPE;
  v_res jsonb;
  v_extra uuid[];
  v_count integer;
  v_free_sms uuid;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
BEGIN
  SELECT * INTO v_pay FROM public.subscription_mm_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unknown_payment');
  END IF;
  IF v_pay.status NOT IN ('pending', 'needs_review') THEN
    RETURN jsonb_build_object('outcome', 'already_settled', 'status', v_pay.status);
  END IF;

  IF p_decision = 'refuse' THEN
    IF v_reason IS NULL THEN
      RETURN jsonb_build_object('outcome', 'reason_required');
    END IF;
    UPDATE public.subscription_mm_payments
       SET status = 'refused', review_reason = v_reason, public_reason = v_reason,
           decided_at = p_now, decided_by = p_actor
     WHERE id = p_payment_id;
    v_res := jsonb_build_object('outcome', 'refused', 'tenant_id', v_pay.tenant_id);
  ELSE
    IF p_decision <> 'confirm' OR p_received IS NULL OR p_received <= 0 THEN
      RETURN jsonb_build_object('outcome', 'invalid_decision');
    END IF;
    IF (p_received <> v_pay.amount OR v_pay.sms_id IS NULL OR cardinality(p_extra_refs) > 0)
       AND v_reason IS NULL THEN
      RETURN jsonb_build_object('outcome', 'reason_required');
    END IF;

    IF cardinality(p_extra_refs) > 0 THEN
      -- Verrou PUIS controle : un rapprochement concurrent ne peut plus
      -- consommer ces SMS entre la verification et l'ecriture (contre-audit N5).
      SELECT array_agg(q.id) INTO v_extra FROM (
        SELECT s.id FROM public.subscription_mm_sms s
         WHERE s.operator = v_pay.operator AND s.transaction_ref = ANY (p_extra_refs)
         FOR UPDATE
      ) q;
      IF coalesce(cardinality(v_extra), 0) <> cardinality(p_extra_refs) OR EXISTS (
        SELECT 1 FROM public.subscription_mm_sms s
         WHERE s.id = ANY (v_extra)
           AND (s.consumed_by IS NOT NULL OR s.id = v_pay.sms_id
                OR s.transaction_ref = v_pay.transaction_ref OR EXISTS (
             SELECT 1 FROM public.subscription_mm_payments p WHERE p.sms_id = s.id))
      ) THEN
        RETURN jsonb_build_object('outcome', 'extra_sms_unavailable');
      END IF;
      -- Solde non verifie : peut-etre un faux SMS. Jamais compte comme argent
      -- recu par ce biais (contre-audit 2, R2).
      IF EXISTS (SELECT 1 FROM public.subscription_mm_sms s
                  WHERE s.id = ANY (v_extra) AND s.balance_check <> 'ok') THEN
        RETURN jsonb_build_object('outcome', 'extra_sms_unverified');
      END IF;
    END IF;

    -- Declaration sans SMS rattache (payeur different, SMS en retard) : le SMS
    -- du meme numero, s'il est libre, lui est rattache et sera consomme par
    -- l'application. Il ne peut donc plus etre recompte ailleurs comme envoi
    -- supplementaire. Numero deja applique a une autre declaration : refus net.
    IF v_pay.sms_id IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.subscription_mm_payments p
                  WHERE p.operator = v_pay.operator AND p.transaction_ref = v_pay.transaction_ref
                    AND p.status = 'applied') THEN
        RETURN jsonb_build_object('outcome', 'ref_used');
      END IF;
      SELECT s.id INTO v_free_sms FROM public.subscription_mm_sms s
       WHERE s.operator = v_pay.operator AND s.transaction_ref = v_pay.transaction_ref
         AND s.consumed_by IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.subscription_mm_payments p WHERE p.sms_id = s.id)
       FOR UPDATE;
      IF v_free_sms IS NOT NULL THEN
        UPDATE public.subscription_mm_payments SET sms_id = v_free_sms WHERE id = p_payment_id;
      END IF;
    END IF;

    v_res := public.mm_apply_payment(p_payment_id, p_received, true, p_now);
    IF v_res->>'outcome' <> 'applied' THEN
      RETURN v_res;
    END IF;
    UPDATE public.subscription_mm_payments
       SET decided_at = p_now, decided_by = p_actor,
           review_reason = coalesce(v_reason, review_reason)
     WHERE id = p_payment_id;
    IF v_extra IS NOT NULL THEN
      UPDATE public.subscription_mm_sms SET consumed_by = p_payment_id
       WHERE id = ANY (v_extra) AND consumed_by IS NULL;
      GET DIAGNOSTICS v_count = ROW_COUNT;
      IF v_count <> cardinality(v_extra) THEN
        RAISE EXCEPTION 'SMS supplementaire deja consomme' USING ERRCODE = 'serialization_failure';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.platform_audit_log (
    actor_user_id, actor_email, action, target_type, target_id, tenant_id, reason, metadata
  ) VALUES (
    p_actor, p_actor_email,
    CASE p_decision WHEN 'refuse' THEN 'mm_payment_refuse' ELSE 'mm_payment_confirm' END,
    'subscription_mm_payment', p_payment_id, v_pay.tenant_id, v_reason,
    jsonb_build_object(
      'expected_amount', v_pay.amount,
      'received_amount', p_received,
      'transaction_ref', v_pay.transaction_ref,
      'extra_refs', to_jsonb(p_extra_refs)
    )
  );
  RETURN v_res;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Rappels de renouvellement (J-7, J-3, J0)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_renewals_due(p_now timestamptz, p_limit integer)
RETURNS TABLE (
  payment_id uuid,
  tenant_id uuid,
  plan text,
  billing_interval text,
  period_end timestamptz,
  reminder text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- L'echeance est celle du RESTAURANT (subscription_current_period_end), pas
  -- celle du dernier paiement : une prolongation faite a la main par le super
  -- administrateur est respectee, et ne fait plus disparaitre rappels et gel.
  SELECT p.id, t.id, p.plan, p.billing_interval, t.subscription_current_period_end,
         CASE
           WHEN t.subscription_current_period_end <= p_now + interval '1 day' THEN 'd0'
           WHEN t.subscription_current_period_end <= p_now + interval '3 days' THEN 'd3'
           ELSE 'd7'
         END
    FROM public.tenants t
    JOIN LATERAL (
      -- Rappels comptes seulement s'ils visaient l'echeance actuelle.
      SELECT q.id, q.plan, q.billing_interval,
             CASE WHEN q.reminders_for = t.subscription_current_period_end THEN q.reminder_d0_at END
               AS reminder_d0_at,
             CASE WHEN q.reminders_for = t.subscription_current_period_end THEN q.reminder_d3_at END
               AS reminder_d3_at,
             CASE WHEN q.reminders_for = t.subscription_current_period_end THEN q.reminder_d7_at END
               AS reminder_d7_at
        FROM public.subscription_mm_payments q
       WHERE q.tenant_id = t.id AND q.status = 'applied'
       ORDER BY q.period_end DESC
       LIMIT 1
    ) p ON true
   WHERE t.subscription_status = 'active'
     AND t.deleted_at IS NULL
     AND t.suspended_at IS NULL
     AND t.stripe_subscription_id IS NULL
     AND t.subscription_current_period_end > p_now
     AND t.subscription_current_period_end <= p_now + interval '7 days'
     AND (
       (t.subscription_current_period_end <= p_now + interval '1 day' AND p.reminder_d0_at IS NULL)
       OR (t.subscription_current_period_end > p_now + interval '1 day'
           AND t.subscription_current_period_end <= p_now + interval '3 days'
           AND p.reminder_d3_at IS NULL)
       OR (t.subscription_current_period_end > p_now + interval '3 days'
           AND p.reminder_d7_at IS NULL)
     )
   ORDER BY t.subscription_current_period_end
   LIMIT p_limit;
$$;

-- Le super administrateur saisit le solde REEL (chiffre par l'application) :
-- reference et journal dans la MEME transaction. Le montant n'est jamais journalise.
CREATE OR REPLACE FUNCTION public.mm_set_balance(
  p_device_id text,
  p_balance_enc text,
  p_actor uuid,
  p_actor_email text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.subscription_mm_devices SET balance_enc = p_balance_enc
   WHERE device_id = p_device_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.platform_audit_log (
    actor_user_id, actor_email, action, target_type, target_label, metadata
  ) VALUES (
    p_actor, p_actor_email, 'mm_balance_set', 'subscription_mm_device', p_device_id, '{}'::jsonb
  );
  RETURN true;
END;
$$;

-- Memorise un rappel envoye pour l'echeance p_period_end. Une echeance
-- differente de la precedente (prolongee a la main) efface les anciens rappels.
CREATE OR REPLACE FUNCTION public.mm_mark_reminded(
  p_payment_id uuid,
  p_reminder text,
  p_period_end timestamptz,
  p_now timestamptz DEFAULT now()
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_reminder NOT IN ('d7', 'd3', 'd0') THEN
    RAISE EXCEPTION 'rappel inconnu' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.subscription_mm_payments SET
    reminder_d7_at = CASE WHEN p_reminder = 'd7' THEN p_now
                          WHEN reminders_for IS DISTINCT FROM p_period_end THEN NULL
                          ELSE reminder_d7_at END,
    reminder_d3_at = CASE WHEN p_reminder = 'd3' THEN p_now
                          WHEN reminders_for IS DISTINCT FROM p_period_end THEN NULL
                          ELSE reminder_d3_at END,
    reminder_d0_at = CASE WHEN p_reminder = 'd0' THEN p_now
                          WHEN reminders_for IS DISTINCT FROM p_period_end THEN NULL
                          ELSE reminder_d0_at END,
    reminders_for = p_period_end
  WHERE id = p_payment_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Gel apres le delai de grace
-- ---------------------------------------------------------------------------
-- Gele les restaurants actifs payes par Orange Money (au moins un paiement
-- applique, aucun abonnement Stripe) dont l'echeance du restaurant est finie
-- depuis plus que p_grace (3 jours, decision du proprietaire). Une
-- declaration ouverte de moins de p_pending_grace (72 h) retarde le gel : le
-- restaurant a paye, la verification est en cours. Ce report ne vaut qu'UNE
-- fois par echeance : apres un refus depuis l'echeance, plus aucun report
-- (une fausse declaration ne s'achete pas 3 jours de plus a repetition).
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
BEGIN
  WITH due AS (
    SELECT t.id
      FROM public.tenants t
     WHERE t.subscription_status = 'active'
       AND t.deleted_at IS NULL
       AND t.stripe_subscription_id IS NULL
       AND t.subscription_current_period_end < p_now - p_grace
       AND EXISTS (
         SELECT 1 FROM public.subscription_mm_payments p
          WHERE p.tenant_id = t.id
            AND p.status = 'applied'
       )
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
  )
  UPDATE public.tenants t
     SET subscription_status = 'frozen', is_active = false, freeze_reason = 'mobile_money_unpaid'
    FROM due
   WHERE t.id = due.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.mm_apply_payment(uuid, bigint, boolean, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_try_match(text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_admin_decide(uuid, text, bigint, text, uuid, text, text[], timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_declare(uuid, uuid, text, text, text, bigint, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_renewals_due(timestamptz, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_freeze_overdue(timestamptz, interval, interval, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_apply_payment(uuid, bigint, boolean, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_try_match(text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_admin_decide(uuid, text, bigint, text, uuid, text, text[], timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_declare(uuid, uuid, text, text, text, bigint, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_renewals_due(timestamptz, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mm_set_balance(text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_set_balance(text, text, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.mm_mark_reminded(uuid, text, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_mark_reminded(uuid, text, timestamptz, timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_freeze_overdue(timestamptz, interval, interval, integer) TO service_role;

COMMIT;

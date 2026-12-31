import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import type { ManualActivationInput } from '@/lib/validations/manual-subscription.schema';

/**
 * Activation manuelle d'un abonnement (super administrateur). Le client passe
 * ici est TOUJOURS le client service_role : la fonction SQL
 * `manual_activate_subscription` n'est executable que par lui. L'appelant a
 * deja verifie le super administrateur et son code TOTP recent.
 *
 * La periode payee devient une ligne `applied` de `subscription_mm_payments`
 * (operator = 'manual') : rappels, gel a J+3 et garde carte de l'abonnement
 * Orange Money s'appliquent sans autre code.
 */

export interface ManualActor {
  userId: string;
  email?: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface ManualHistoryEntry {
  id: string;
  plan: string;
  months: number | null;
  amount: number;
  currency: string;
  paymentMethod: string | null;
  reference: string;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
}

export interface ManualSubscriptionState {
  status: string | null;
  plan: string | null;
  periodEnd: string | null;
  trialEndsAt: string | null;
  /** Debut de la periode a payer, garde par l'attente de paiement en cours. */
  waitStart: string | null;
  /** La fin de periode vient d'un paiement enregistre. */
  periodPaid: boolean;
  /** Jour du mois sur lequel cette fin est calee (31 -> 28 fevrier -> 31 mars). */
  anchorDay: number | null;
  freezeReason: string | null;
  hasStripeSubscription: boolean;
  /** Operateur de la derniere periode payee appliquee : 'manual', 'orange_money' ou null. */
  paidBy: string | null;
  history: ManualHistoryEntry[];
}

const HISTORY_LIMIT = 20;

export function createManualSubscriptionService(admin: SupabaseClient) {
  return {
    /**
     * Une declaration Orange Money attend une decision (`pending` ou
     * `needs_review`, les seuls statuts ouverts : aucun n'expire). Une saisie
     * manuelle ferait payer deux periodes au meme argent. Lecture ratee : erreur.
     * ponytail: lecture sans verrou, une declaration arrivee juste apres passe ;
     * le controle dans manual_activate_subscription (migration) fermerait la course.
     */
    async hasOpenMobileMoneyDeclaration(tenantId: string): Promise<boolean> {
      const { data, error } = await admin
        .from('subscription_mm_payments')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('status', ['pending', 'needs_review'])
        .limit(1);
      if (error || !data) {
        throw new ServiceError(
          "Paiements Orange Money illisibles : rien n'a été enregistré. Réessayez.",
          'INTERNAL',
        );
      }
      return data.length > 0;
    },

    /** Deja ecrit pour ce restaurant : la base repondra "deja enregistre", sans rien ajouter. */
    async isRecorded(tenantId: string, reference: string): Promise<boolean> {
      const { data } = await admin
        .from('subscription_mm_payments')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('operator', 'manual')
        .eq('transaction_ref', reference)
        .limit(1);
      return (data?.length ?? 0) > 0;
    },

    async activate(
      input: ManualActivationInput,
      actor: ManualActor,
      now: Date,
    ): Promise<Record<string, unknown>> {
      const { data, error } = await admin.rpc('manual_activate_subscription', {
        p_tenant_id: input.tenantId,
        p_plan: input.plan,
        p_months: input.months,
        p_amount: input.amount,
        p_currency: input.currency,
        p_method: input.method,
        p_ref: input.reference,
        p_note: input.note ?? null,
        p_actor: actor.userId,
        p_actor_email: actor.email ?? null,
        p_ip: actor.ip,
        p_user_agent: actor.userAgent,
        p_now: now.toISOString(),
      });
      if (error) throw new ServiceError('Activation non enregistrée.', 'INTERNAL');
      return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    },

    async state(tenantId: string): Promise<ManualSubscriptionState> {
      const [tenant, rows, last, wait] = await Promise.all([
        admin
          .from('tenants')
          .select(
            'subscription_status, subscription_plan, subscription_current_period_end, trial_ends_at, freeze_reason, stripe_subscription_id',
          )
          .eq('id', tenantId)
          .maybeSingle(),
        admin
          .from('subscription_mm_payments')
          .select(
            'id, plan, months, amount, currency, payment_method, transaction_ref, period_start, period_end, created_at',
          )
          .eq('tenant_id', tenantId)
          .eq('operator', 'manual')
          .order('created_at', { ascending: false })
          .limit(HISTORY_LIMIT),
        admin
          .from('subscription_mm_payments')
          .select('operator, period_end, anchor_day')
          .eq('tenant_id', tenantId)
          .eq('status', 'applied')
          .order('period_end', { ascending: false }),
        admin
          .from('subscription_payment_waits')
          .select('period_start, until, renews_period_end')
          .eq('tenant_id', tenantId)
          .is('closed_at', null)
          .maybeSingle(),
      ]);
      if (tenant.error || rows.error || last.error || wait.error)
        throw new ServiceError('Abonnement illisible.', 'INTERNAL');
      if (!tenant.data) throw new ServiceError('Restaurant introuvable.', 'NOT_FOUND');
      const t = tenant.data as Record<string, string | null>;
      const paid = (last.data ?? []) as Array<{
        operator: string;
        period_end: string | null;
        anchor_day: number | null;
      }>;
      // Pas forcement le dernier : une formule changee en cours de route laisse
      // derriere elle une periode payee qui finissait plus tard.
      const current = paid.find((p) => p.period_end === t.subscription_current_period_end);
      const open = wait.data as {
        period_start: string;
        until: string;
        renews_period_end: string | null;
      } | null;
      // Une attente ne vaut que pour la date qu'elle prolonge.
      const waitHolds =
        open !== null &&
        (open.renews_period_end
          ? open.renews_period_end === t.subscription_current_period_end
          : open.until === t.trial_ends_at);
      return {
        status: t.subscription_status,
        plan: t.subscription_plan,
        periodEnd: t.subscription_current_period_end,
        trialEndsAt: t.trial_ends_at,
        waitStart: waitHolds ? open.period_start : null,
        periodPaid: current !== undefined && current.period_end !== null,
        anchorDay: current?.anchor_day ?? null,
        freezeReason: t.freeze_reason,
        hasStripeSubscription: t.stripe_subscription_id !== null,
        paidBy: paid[0]?.operator ?? null,
        history: ((rows.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          plan: String(r.plan),
          months: typeof r.months === 'number' ? r.months : null,
          amount: Number(r.amount),
          currency: String(r.currency),
          paymentMethod: (r.payment_method as string | null) ?? null,
          reference: String(r.transaction_ref),
          periodStart: (r.period_start as string | null) ?? null,
          periodEnd: (r.period_end as string | null) ?? null,
          createdAt: String(r.created_at),
        })),
      };
    },
  };
}

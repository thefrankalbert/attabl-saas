import type { SupabaseClient } from '@supabase/supabase-js';
import { keepOpenRefusal, type KeepOpenRefusal } from '@/lib/billing/keep-open';
import type { KeepOpenInput } from '@/lib/validations/keep-open.schema';
import { ServiceError } from './errors';
import type { PlatformActor } from './platform-admin.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const REFUSALS: Record<KeepOpenRefusal, string> = {
  deleted: "Ce restaurant est dans la corbeille : restaurez-le d'abord.",
  suspended: "Ce restaurant est suspendu : levez la suspension d'abord.",
  dispute: 'Un litige de paiement est en cours : réglez-le dans Stripe avant de rouvrir.',
  card_unpaid: 'Une facture par carte est impayée : elle se règle dans Stripe.',
  card_subscription:
    'Ce restaurant a un abonnement par carte : il se gère dans Stripe, pas par une attente.',
  already_paid:
    "L'abonnement de ce restaurant est déjà actif, et sa période payée ne finit pas dans les 7 jours : il n'y a pas de paiement à attendre.",
  nothing_to_wait:
    'Seul un restaurant dont l\'essai ou la période payée se termine peut rester ouvert en attendant. Utilisez "Abonnement" pour celui-ci.',
};

export interface KeepOpenResult {
  /** Dernier jour ouvert sans paiement (ISO). */
  until: string;
}

/**
 * Garde un restaurant ouvert pendant que son paiement arrive, SANS enregistrer
 * d'argent. Essai: il repart jusqu'a la date choisie (`trial_ends_at`).
 * Renouvellement: le restaurant reste actif avec sa formule, et le gel de la nuit
 * attend cette date (`subscription_payment_waits`).
 *
 * A appeler avec le client service_role, apres `requireSuperAdmin()`.
 */
export function createKeepOpenService(admin: SupabaseClient) {
  return {
    async keepOpen(
      input: KeepOpenInput,
      actor: PlatformActor,
      now: Date = new Date(),
    ): Promise<KeepOpenResult> {
      const { data: row, error } = await admin
        .from('tenants')
        .select(
          'name, slug, is_active, subscription_status, freeze_reason, trial_ends_at, subscription_current_period_end, stripe_subscription_id, suspended_at, deleted_at',
        )
        .eq('id', input.tenantId)
        .maybeSingle();
      if (error) throw new ServiceError('Restaurant illisible, réessayez', 'INTERNAL', error);
      if (!row) throw new ServiceError('Restaurant introuvable', 'NOT_FOUND');

      const refusal = keepOpenRefusal(row, now.getTime());
      if (refusal) throw new ServiceError(REFUSALS[refusal], 'VALIDATION');

      const until = new Date(now.getTime() + input.days * DAY_MS);
      // Le geste ne raccourcit jamais ce qui court deja.
      const paid =
        row.subscription_status === 'active' || row.freeze_reason === 'mobile_money_unpaid';
      const end = paid ? row.subscription_current_period_end : row.trial_ends_at;
      if (end && new Date(end) >= until) {
        throw new ServiceError(
          paid
            ? 'La période payée de ce restaurant se termine déjà plus tard que la date choisie.'
            : "L'essai de ce restaurant se termine déjà plus tard que la date choisie.",
          'VALIDATION',
        );
      }

      // Essai, attente et journal dans une seule transaction, qui rejoue la garde
      // sous le verrou du restaurant (migration 20270102090000).
      const { data, error: writeError } = await admin.rpc('keep_subscription_open', {
        p_tenant_id: input.tenantId,
        p_days: input.days,
        p_method: input.method,
        p_note: input.note || null,
        p_actor: actor.userId,
        p_actor_email: actor.email ?? null,
        p_ip: null,
        p_user_agent: null,
        p_now: now.toISOString(),
      });
      if (writeError) {
        throw new ServiceError("Le restaurant n'a pas pu être rouvert", 'INTERNAL', writeError);
      }
      const result = data as { outcome?: string; until?: string } | null;
      if (result?.outcome !== 'kept_open' || !result.until) {
        throw new ServiceError(
          "L'état de ce restaurant vient de changer. Rechargez la page.",
          'CONFLICT',
        );
      }
      return { until: new Date(result.until).toISOString() };
    },
  };
}

/** Attente de paiement ouverte sur un renouvellement. */
export interface RenewalWait {
  until: string;
  renews_period_end: string;
}

/** Renouvellements gardes ouverts en attendant leur paiement (id -> attente). */
export async function loadRenewalWaits(
  admin: SupabaseClient,
): Promise<Record<string, RenewalWait>> {
  const { data, error } = await admin
    .from('subscription_payment_waits')
    .select('tenant_id, until, renews_period_end')
    .is('closed_at', null)
    .not('renews_period_end', 'is', null);
  if (error) throw new ServiceError('Attentes illisibles', 'INTERNAL', error);
  return Object.fromEntries(
    (data ?? []).map((w) => [
      w.tenant_id,
      { until: w.until, renews_period_end: w.renews_period_end },
    ]),
  );
}

/** Nombre de fois ou chaque restaurant a deja ete garde ouvert (id -> nombre). */
export async function loadKeepOpenCounts(admin: SupabaseClient): Promise<Record<string, number>> {
  // ponytail: une lecture sans pagination (1000 lignes PostgREST), les plus
  // recentes d'abord; compter en SQL si la console en depasse un jour autant.
  const { data, error } = await admin
    .from('platform_audit_log')
    .select('tenant_id, action')
    .in('action', ['keep_open_tenant', 'keep_open_tenant_failed'])
    .order('created_at', { ascending: false });
  if (error) throw new ServiceError('Journal illisible', 'INTERNAL', error);
  const counts: Record<string, number> = {};
  for (const { tenant_id, action } of data ?? []) {
    if (!tenant_id) continue;
    counts[tenant_id] = (counts[tenant_id] ?? 0) + (action === 'keep_open_tenant' ? 1 : -1);
  }
  return counts;
}

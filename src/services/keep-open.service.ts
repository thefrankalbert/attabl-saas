import type { SupabaseClient } from '@supabase/supabase-js';
import { keepOpenRefusal, type KeepOpenRefusal } from '@/lib/billing/keep-open';
import type { KeepOpenInput } from '@/lib/validations/keep-open.schema';
import { ServiceError } from './errors';
import { recordPlatformAudit, type PlatformActor } from './platform-admin.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const REFUSALS: Record<KeepOpenRefusal, string> = {
  deleted: "Ce restaurant est dans la corbeille : restaurez-le d'abord.",
  suspended: "Ce restaurant est suspendu : levez la suspension d'abord.",
  dispute: 'Un litige de paiement est en cours : réglez-le dans Stripe avant de rouvrir.',
  card_unpaid: 'Une facture par carte est impayée : elle se règle dans Stripe.',
  card_subscription:
    'Ce restaurant a un abonnement par carte : il se gère dans Stripe, pas par une attente.',
  already_paid:
    "L'abonnement de ce restaurant est déjà actif : il n'y a pas de paiement à attendre.",
  not_trial:
    'Seul un restaurant en essai, ou dont l\'essai est terminé, peut rester ouvert en attendant. Utilisez "Abonnement" pour celui-ci.',
};

export interface KeepOpenResult {
  /** Nouvelle fin d'essai (ISO). */
  until: string;
}

/**
 * Garde un restaurant ouvert pendant que son paiement arrive, SANS enregistrer
 * d'argent: l'essai repart jusqu'a la date choisie. Le gel de la nuit et le
 * blocage des commandes lisent `trial_ends_at`: rien d'autre a changer.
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
          'name, slug, is_active, subscription_status, freeze_reason, trial_ends_at, stripe_subscription_id, suspended_at, deleted_at',
        )
        .eq('id', input.tenantId)
        .maybeSingle();
      if (error) throw new ServiceError('Restaurant illisible, réessayez', 'INTERNAL', error);
      if (!row) throw new ServiceError('Restaurant introuvable', 'NOT_FOUND');

      const refusal = keepOpenRefusal(row);
      if (refusal) throw new ServiceError(REFUSALS[refusal], 'VALIDATION');

      const until = new Date(now.getTime() + input.days * DAY_MS);
      // Le geste ne raccourcit jamais un essai en cours.
      if (row.trial_ends_at && new Date(row.trial_ends_at) >= until) {
        throw new ServiceError(
          "L'essai de ce restaurant se termine déjà plus tard que la date choisie.",
          'VALIDATION',
        );
      }

      const target = {
        targetType: 'tenant',
        targetId: input.tenantId,
        targetLabel: `${row.name} (${row.slug})`,
        tenantId: input.tenantId,
      } as const;
      // Journal AVANT l'ouverture: sans lui, rien ne s'ouvre. Il garde l'ancienne
      // fin d'essai et l'heure de reouverture, seules traces de la date a
      // laquelle la periode payee devra commencer.
      const logged = await recordPlatformAudit(admin, actor, {
        ...target,
        action: 'keep_open_tenant',
        reason: input.note || null,
        metadata: {
          expected_method: input.method,
          days: input.days,
          reopened_at: now.toISOString(),
          previous: {
            subscription_status: row.subscription_status,
            is_active: row.is_active,
            freeze_reason: row.freeze_reason,
            trial_ends_at: row.trial_ends_at,
          },
          next: { subscription_status: 'trial', trial_ends_at: until.toISOString() },
        },
      });
      if (!logged) {
        throw new ServiceError(
          "Le journal n'a pas pu être écrit : le restaurant n'a pas été rouvert. Réessayez.",
          'INTERNAL',
        );
      }

      // L'ecriture rejoue la garde: un paiement, une suspension ou une
      // suppression arrives depuis la lecture ne sont pas ecrases.
      const write = admin
        .from('tenants')
        .update(
          {
            subscription_status: 'trial',
            is_active: true,
            freeze_reason: null,
            trial_ends_at: until.toISOString(),
          },
          { count: 'exact' },
        )
        .eq('id', input.tenantId)
        .eq('subscription_status', row.subscription_status)
        .is('deleted_at', null)
        .is('suspended_at', null)
        .is('stripe_subscription_id', null)
        .or('freeze_reason.is.null,freeze_reason.eq.trial_expired');
      // Deux prolongations en meme temps: la seconde ne raccourcit pas la premiere.
      const { error: writeError, count } = await (row.trial_ends_at
        ? write.eq('trial_ends_at', row.trial_ends_at)
        : write.is('trial_ends_at', null));
      if (writeError || !count) {
        // Le journal annoncait une ouverture qui n'a pas eu lieu: il le dit.
        await recordPlatformAudit(admin, actor, { ...target, action: 'keep_open_tenant_failed' });
        throw writeError
          ? new ServiceError("Le restaurant n'a pas pu être rouvert", 'INTERNAL', writeError)
          : new ServiceError(
              "L'état de ce restaurant vient de changer. Rechargez la page.",
              'CONFLICT',
            );
      }
      return { until: until.toISOString() };
    },
  };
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

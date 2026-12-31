'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireSuperAdmin } from '@/lib/auth/require-super-admin';
import { AuthError } from '@/lib/auth/get-session';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { CACHE_TAG_TENANT_CONFIG } from '@/lib/cache-tags';
import { logger } from '@/lib/logger';
import { getClientIpBruteFromHeaders } from '@/lib/rate-limit';
import { clearDeadStripeSubscription } from '@/lib/billing/orange-money/clear-dead-stripe';
import { closeCardCheckoutsAfterOrangeMoney } from '@/lib/billing/orange-money/close-card-checkouts';
import {
  mobileMoneyBalanceSchema,
  mobileMoneyDecisionSchema,
} from '@/lib/validations/sms-gateway.schema';
import {
  manualActivationSchema,
  manualHistorySchema,
} from '@/lib/validations/manual-subscription.schema';
import { ServiceError } from '@/services/errors';
import { createMobileMoneySubscriptionService } from '@/services/mobile-money-subscription.service';
import {
  createManualSubscriptionService,
  type ManualSubscriptionState,
} from '@/services/manual-subscription.service';
import { loadClientHistory, type ClientHistory } from '@/services/client-history.service';

type ActionResponse = { success?: boolean; error?: string; code?: string };

const MESSAGES: Record<string, string> = {
  reason_required: 'Indiquez la raison.',
  already_settled: 'Ce paiement a déjà été traité.',
  ref_used: 'Ce numéro de transaction a déjà payé un autre abonnement.',
  tenant_suspended: 'Restaurant bloqué : levez le blocage avant de confirmer.',
  tenant_not_found: 'Restaurant introuvable.',
  unknown_payment: 'Paiement introuvable.',
  invalid_decision: 'Décision invalide.',
  tenant_in_dispute:
    'Restaurant fermé pour un litige de paiement : réglez le litige avant de confirmer.',
  stripe_still_active:
    'Ce restaurant a encore un abonnement par carte : résiliez-le dans Stripe avant de confirmer.',
  extra_sms_unverified:
    "Le solde d'un SMS supplémentaire n'est pas vérifié : contrôlez l'historique Orange Money, puis confirmez sans ce numéro en indiquant la raison.",
  extra_sms_unavailable:
    'Un des numéros de transaction supplémentaires est inconnu ou déjà utilisé.',
  tenant_stripe_unpaid:
    'Restaurant fermé pour une facture carte impayée : réglez-la dans Stripe avant.',
  actor_required: 'Auteur de la décision inconnu.',
};

const MANUAL_MM_OPEN = "Confirmez ou refusez d'abord le paiement Orange Money.";
const MANUAL_REF_USED = 'Cette référence a déjà servi pour un autre restaurant.';
const MANUAL_REF_CONFLICT =
  'Cette référence est déjà enregistrée pour ce restaurant avec une autre formule, durée, somme, devise ou mode de paiement. Vérifiez la saisie, ou utilisez une nouvelle référence.';

/**
 * Le super administrateur confirme ou refuse un paiement d'abonnement Orange
 * Money que le rapprochement automatique n'a pas pu traiter. Garde : super
 * administrateur, dernier code TOTP de moins de 15 minutes (ecriture d'argent).
 */
export async function actionDecideMobileMoneyPayment(input: unknown): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin({ recentWithinSeconds: FENETRE_SENSIBLE_SECONDES });
    const parsed = mobileMoneyDecisionSchema.safeParse(input);
    if (!parsed.success) return { error: 'Données invalides.' };

    const service = createMobileMoneySubscriptionService(createAdminClient());
    // Ancien client carte : un abonnement Stripe mort ne doit pas bloquer la
    // confirmation (stripe_still_active). Vivant, il reste bloquant.
    if (parsed.data.decision === 'confirm') {
      const tenantId = await service.tenantOfPayment(parsed.data.paymentId);
      if (tenantId) await clearDeadStripeSubscription(tenantId);
    }
    const result = await service.decide(
      parsed.data,
      { userId: user.id, email: user.email },
      new Date(),
    );
    const outcome = String(result.outcome ?? '');
    if (outcome !== 'applied' && outcome !== 'refused') {
      return { error: MESSAGES[outcome] ?? 'Décision impossible.' };
    }
    if (outcome === 'applied' && typeof result.tenant_id === 'string') {
      await closeCardCheckoutsAfterOrangeMoney(result.tenant_id);
    }
    updateTag(CACHE_TAG_TENANT_CONFIG);
    revalidatePath('/admin/platform');
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    if (err instanceof ServiceError) return { error: err.message };
    logger.error('mobile-money decision failed', err);
    return { error: 'Décision impossible.' };
  }
}

/**
 * Le super administrateur saisit le solde REEL du compte Orange Money d'ATTABL
 * (lu dans l'application Orange Money) : il devient la reference de la
 * verification des SMS. Meme garde que les decisions (TOTP recent).
 */
export async function actionSetMobileMoneyBalance(input: unknown): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin({ recentWithinSeconds: FENETRE_SENSIBLE_SECONDES });
    const parsed = mobileMoneyBalanceSchema.safeParse(input);
    if (!parsed.success) return { error: 'Données invalides.' };
    await createMobileMoneySubscriptionService(createAdminClient()).setBalanceAnchor(
      parsed.data.deviceId,
      parsed.data.balanceCents,
      { userId: user.id, email: user.email },
    );
    revalidatePath('/admin/platform');
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    if (err instanceof ServiceError) return { error: err.message };
    logger.error('mobile-money balance failed', err);
    return { error: 'Solde non enregistré.' };
  }
}

type ManualActivationResponse = ActionResponse & {
  /** Meme reference deja enregistree pour ce restaurant : rien n'a change. */
  alreadyApplied?: boolean;
  periodEnd?: string;
};

/**
 * Le super administrateur enregistre une periode payee hors Orange Money
 * automatique (especes, virement, autre mobile money). Garde : super
 * administrateur, code TOTP de moins de 15 minutes (ecriture d'argent).
 * Idempotent sur la reference ; refuse tant qu'un abonnement Stripe vit ou
 * qu'une declaration Orange Money attend une decision.
 */
export async function actionManualActivateSubscription(
  input: unknown,
): Promise<ManualActivationResponse> {
  try {
    const { user } = await requireSuperAdmin({ recentWithinSeconds: FENETRE_SENSIBLE_SECONDES });
    const parsed = manualActivationSchema.safeParse(input);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Données invalides.' };
    }
    const service = createManualSubscriptionService(createAdminClient());
    const { tenantId, reference } = parsed.data;
    if (
      (await service.hasOpenMobileMoneyDeclaration(tenantId)) &&
      !(await service.isRecorded(tenantId, reference))
    ) {
      return { error: MANUAL_MM_OPEN };
    }
    const h = await headers();
    const brute = getClientIpBruteFromHeaders(h);
    const ip = brute === 'anonymous' ? null : brute;
    const userAgent = h.get('user-agent');

    // Ancien client carte : un abonnement Stripe mort ne bloque pas. Vivant, il
    // reste bloquant (stripe_still_active, verifie dans la fonction SQL).
    await clearDeadStripeSubscription(parsed.data.tenantId);
    const result = await service.activate(
      parsed.data,
      { userId: user.id, email: user.email, ip, userAgent },
      new Date(),
    );
    const outcome = String(result.outcome ?? '');
    const periodEnd = typeof result.period_end === 'string' ? result.period_end : undefined;
    if (outcome === 'already_applied') return { success: true, alreadyApplied: true, periodEnd };
    if (outcome !== 'applied') {
      const message =
        outcome === 'ref_used'
          ? MANUAL_REF_USED
          : outcome === 'ref_conflict'
            ? MANUAL_REF_CONFLICT
            : MESSAGES[outcome];
      return { error: message ?? 'Activation impossible.' };
    }
    await closeCardCheckoutsAfterOrangeMoney(parsed.data.tenantId);
    updateTag(CACHE_TAG_TENANT_CONFIG);
    revalidatePath('/admin/platform');
    return { success: true, periodEnd };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    if (err instanceof ServiceError) return { error: err.message };
    logger.error('manual subscription activation failed', err);
    return { error: 'Activation impossible.' };
  }
}

/** Etat de l'abonnement et historique des periodes enregistrees a la main (lecture). */
export async function actionGetManualSubscriptionState(
  tenantId: unknown,
): Promise<{ state?: ManualSubscriptionState; error?: string; code?: string }> {
  try {
    await requireSuperAdmin();
    const parsed = manualHistorySchema.safeParse(tenantId);
    if (!parsed.success) return { error: 'Restaurant invalide.' };
    const state = await createManualSubscriptionService(createAdminClient()).state(parsed.data);
    return { state };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    if (err instanceof ServiceError) return { error: err.message };
    logger.error('manual subscription state failed', err);
    return { error: 'Abonnement illisible.' };
  }
}

/** Paiements et mouvements d'un restaurant, pour sa fiche. Lecture seule. */
export async function actionGetClientHistory(
  tenantId: unknown,
): Promise<{ history?: ClientHistory; error?: string; code?: string }> {
  try {
    await requireSuperAdmin();
    const parsed = manualHistorySchema.safeParse(tenantId);
    if (!parsed.success) return { error: 'Restaurant invalide.' };
    return { history: await loadClientHistory(createAdminClient(), parsed.data) };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    logger.error('client history failed', err);
    return { error: 'Historique illisible.' };
  }
}

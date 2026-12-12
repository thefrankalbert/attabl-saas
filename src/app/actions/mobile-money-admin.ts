'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireSuperAdmin } from '@/lib/auth/require-super-admin';
import { AuthError } from '@/lib/auth/get-session';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { CACHE_TAG_TENANT_CONFIG } from '@/lib/cache-tags';
import { logger } from '@/lib/logger';
import { clearDeadStripeSubscription } from '@/lib/billing/orange-money/clear-dead-stripe';
import { closeCardCheckoutsAfterOrangeMoney } from '@/lib/billing/orange-money/close-card-checkouts';
import {
  mobileMoneyBalanceSchema,
  mobileMoneyDecisionSchema,
} from '@/lib/validations/sms-gateway.schema';
import { ServiceError } from '@/services/errors';
import { createMobileMoneySubscriptionService } from '@/services/mobile-money-subscription.service';

type ActionResponse = { success?: boolean; error?: string; code?: string };

const MESSAGES: Record<string, string> = {
  reason_required: 'Indiquez la raison.',
  already_settled: 'Ce paiement a déjà été traité.',
  ref_used: 'Ce numéro de transaction a déjà payé un autre abonnement.',
  tenant_suspended: 'Restaurant suspendu : levez la suspension avant de confirmer.',
  tenant_not_found: 'Restaurant introuvable.',
  unknown_payment: 'Paiement introuvable.',
  invalid_decision: 'Décision invalide.',
  tenant_in_dispute:
    'Restaurant gelé pour un litige de paiement : réglez le litige avant de confirmer.',
  stripe_still_active:
    'Ce restaurant a encore un abonnement par carte : résiliez-le dans Stripe avant de confirmer.',
  extra_sms_unverified:
    "Le solde d'un SMS supplémentaire n'est pas vérifié : contrôlez l'historique Orange Money, puis confirmez sans ce numéro en indiquant la raison.",
  extra_sms_unavailable:
    'Un des numéros de transaction supplémentaires est inconnu ou déjà utilisé.',
};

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

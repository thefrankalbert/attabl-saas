import { getTenantBillingIds } from '@/lib/billing/tenant-billing-ids';
import {
  clearStaleSubscriptionId,
  retrieveStripeSubscriptionStatus,
} from '@/lib/billing/stale-subscription';
import { logger } from '@/lib/logger';

/** Statuts Stripe "mort, plus rien a facturer" (meme liste que existing-subscription.ts). */
const DEAD = ['canceled', 'incomplete_expired'];

/**
 * Un ancien client carte paie par Orange Money : son identifiant d'abonnement
 * Stripe n'est jamais remis a null (existing-subscription.ts). Sans ce
 * nettoyage, tout paiement partirait en revue `abonnement_stripe` puis la
 * confirmation serait refusee (`stripe_still_active`) : argent encaisse,
 * restaurant gele sans issue. On demande donc a Stripe : mort (ou inconnu) ->
 * l'identifiant est efface ; vivant ou Stripe injoignable -> on ne touche a
 * rien (jamais de seconde facturation sur un doute).
 */
export async function clearDeadStripeSubscription(tenantId: string): Promise<void> {
  const billing = await getTenantBillingIds(tenantId);
  const subscriptionId = billing?.stripe_subscription_id;
  if (!subscriptionId) return;
  try {
    const status = await retrieveStripeSubscriptionStatus(subscriptionId);
    if (status === null || DEAD.includes(status)) {
      await clearStaleSubscriptionId(tenantId, subscriptionId);
    }
  } catch (err) {
    logger.warn('Orange Money: statut Stripe illisible, identifiant conserve', {
      tenantId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

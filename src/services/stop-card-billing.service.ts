import { logger } from '@/lib/logger';
import { ServiceError } from './errors';

/**
 * Arret de l'abonnement par carte d'un restaurant qui ferme: par son
 * proprietaire (account-deletion.service.ts) ou depuis la console plateforme
 * (platform-admin.service.ts). Toujours AVANT la fermeture: l'ordre inverse
 * laisserait un restaurant ferme qui continue d'etre preleve.
 */

export interface StripeSubscriptionApi {
  subscriptions: {
    list(params: { customer: string; status: 'all'; limit: number }): Promise<{
      data: { id: string; status: string; metadata?: Record<string, string> | null }[];
    }>;
    cancel(subscriptionId: string): Promise<unknown>;
  };
}

/** Statuts Stripe sans plus rien a facturer: rien a annuler. */
const STRIPE_DEAD_STATUSES = ['canceled', 'incomplete_expired'];

function estIntrouvableChezStripe(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === 'resource_missing'
  );
}

function echecStripe(err: unknown, tenantId: string): ServiceError {
  logger.error('Fermeture: annulation Stripe impossible, rien fermé', err, {
    tenantId,
  });
  return new ServiceError(
    "Impossible d'arrêter l'abonnement pour le moment. Rien n'a été supprimé, réessayez.",
    'INTERNAL',
  );
}

/**
 * Annule TOUT abonnement encore vivant du client Stripe du restaurant, pas
 * seulement l'identifiant stocke: un second abonnement (double caisse,
 * identifiant perime) continuerait sinon a facturer un restaurant ferme.
 *
 * Defense en profondeur: un abonnement dont `metadata.tenant_id` (pose par
 * la caisse) designe un AUTRE restaurant n'est jamais annule, même s'il est
 * rattache au meme client Stripe ou a l'identifiant stocke.
 */
export async function arreterFacturationStripe(
  stripe: StripeSubscriptionApi,
  tenant: { id: string; stripe_customer_id: string | null; stripe_subscription_id: string | null },
): Promise<void> {
  const ids = new Set<string>();
  const etrangers = new Set<string>();
  if (tenant.stripe_subscription_id) ids.add(tenant.stripe_subscription_id);

  if (tenant.stripe_customer_id) {
    try {
      const { data } = await stripe.subscriptions.list({
        customer: tenant.stripe_customer_id,
        status: 'all',
        limit: 100,
      });
      for (const sub of data) {
        const proprietaire = sub.metadata?.tenant_id;
        if (proprietaire && proprietaire !== tenant.id) {
          etrangers.add(sub.id);
        } else if (!STRIPE_DEAD_STATUSES.includes(sub.status)) {
          ids.add(sub.id);
        }
      }
    } catch (err) {
      // Client inconnu chez Stripe: il n'a aucun abonnement a annuler.
      if (!estIntrouvableChezStripe(err)) throw echecStripe(err, tenant.id);
    }
  }

  for (const id of ids) {
    if (etrangers.has(id)) {
      logger.warn("Fermeture: abonnement d'un autre restaurant ignore", {
        tenantId: tenant.id,
        subscriptionId: id,
      });
      continue;
    }
    try {
      await stripe.subscriptions.cancel(id);
    } catch (err) {
      // "Introuvable" = deja annule (reponse mesuree de Stripe, voir
      // stripe-webhook/double-abonnement.ts): c'est l'etat recherche.
      if (!estIntrouvableChezStripe(err)) throw echecStripe(err, tenant.id);
    }
  }
}

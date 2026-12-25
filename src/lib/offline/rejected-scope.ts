import type { OutboxEntry } from './outbox';
import { getOutboxIdentity } from './outbox-identity';

/** Route des commandes du convive : son menu et l'administration partagent le navigateur. */
const GUEST_ORDER_ENDPOINT = '/api/orders';

/**
 * Pertes a montrer sur CET ecran. Le journal est commun a tout le navigateur : sans
 * tri, la caisse d'un restaurant afficherait (et effacerait) les ventes d'un autre.
 */
export function belongsHere(entry: OutboxEntry, scope: 'staff' | 'guest'): boolean {
  const isGuestOrder = entry.endpoint === GUEST_ORDER_ENDPOINT;
  if (scope === 'guest') return isGuestOrder;
  if (isGuestOrder) return false;
  return !entry.ownerTenantId || entry.ownerTenantId === getOutboxIdentity()?.tenantId;
}

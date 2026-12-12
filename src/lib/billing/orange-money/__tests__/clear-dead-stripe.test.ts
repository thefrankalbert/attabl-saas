import { beforeEach, describe, expect, it, vi } from 'vitest';

const getTenantBillingIds = vi.fn();
const retrieveStripeSubscriptionStatus = vi.fn();
const clearStaleSubscriptionId = vi.fn();

vi.mock('@/lib/billing/tenant-billing-ids', () => ({
  getTenantBillingIds: (id: string) => getTenantBillingIds(id),
}));
vi.mock('@/lib/billing/stale-subscription', () => ({
  retrieveStripeSubscriptionStatus: (id: string) => retrieveStripeSubscriptionStatus(id),
  clearStaleSubscriptionId: (t: string, s: string) => clearStaleSubscriptionId(t, s),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }));

import { clearDeadStripeSubscription } from '@/lib/billing/orange-money/clear-dead-stripe';

beforeEach(() => {
  vi.clearAllMocks();
  getTenantBillingIds.mockResolvedValue({
    stripe_customer_id: 'cus',
    stripe_subscription_id: 'sub',
  });
});

describe('clearDeadStripeSubscription (ancien client carte)', () => {
  it('abonnement mort chez Stripe : identifiant efface', async () => {
    retrieveStripeSubscriptionStatus.mockResolvedValue('canceled');
    await clearDeadStripeSubscription('t1');
    expect(clearStaleSubscriptionId).toHaveBeenCalledWith('t1', 'sub');
  });

  it('inconnu de Stripe (404) : identifiant efface', async () => {
    retrieveStripeSubscriptionStatus.mockResolvedValue(null);
    await clearDeadStripeSubscription('t1');
    expect(clearStaleSubscriptionId).toHaveBeenCalledWith('t1', 'sub');
  });

  it('vivant chez Stripe : conserve (jamais de seconde facturation)', async () => {
    retrieveStripeSubscriptionStatus.mockResolvedValue('active');
    await clearDeadStripeSubscription('t1');
    expect(clearStaleSubscriptionId).not.toHaveBeenCalled();
  });

  it('Stripe injoignable : conserve', async () => {
    retrieveStripeSubscriptionStatus.mockRejectedValue(new Error('panne'));
    await clearDeadStripeSubscription('t1');
    expect(clearStaleSubscriptionId).not.toHaveBeenCalled();
  });

  it('aucun abonnement carte : Stripe jamais appele', async () => {
    getTenantBillingIds.mockResolvedValue({
      stripe_customer_id: null,
      stripe_subscription_id: null,
    });
    await clearDeadStripeSubscription('t1');
    expect(retrieveStripeSubscriptionStatus).not.toHaveBeenCalled();
  });
});

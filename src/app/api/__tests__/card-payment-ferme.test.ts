import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Faille du 2026-12-19: en production avec une cle Stripe de TEST, la carte 4242
 * activait un abonnement sans paiement. Les routes qui ouvrent un paiement par
 * carte, et le portail de facturation (le webhook ignore les evenements du mode
 * test en production: une resiliation faite la ne retirerait aucun acces),
 * doivent refuser (503) AVANT tout appel a Stripe.
 */

const createSession = vi.fn();
const updateSubscription = vi.fn();
const createPortalSession = vi.fn();
const limiterCheck = vi.fn(async () => ({ success: true, reset: Date.now() + 60_000 }));

vi.mock('@/lib/stripe/server', () => ({
  stripe: {
    checkout: { sessions: { create: createSession } },
    subscriptions: { update: updateSubscription, retrieve: vi.fn() },
    billingPortal: { sessions: { create: createPortalSession } },
  },
  getStripePriceId: vi.fn().mockReturnValue('price_test_123'),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkoutLimiter: { check: limiterCheck },
  billingPortalLimiter: { check: limiterCheck },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));
vi.mock('@/lib/billing/orange-money/guard', () => ({ refuseIfPaidByOrangeMoney: vi.fn() }));
vi.mock('@/lib/billing/checkout-tenant', () => ({ resolveCheckoutTenant: vi.fn() }));
vi.mock('@/lib/billing/stale-subscription', () => ({
  retrieveStripeSubscriptionStatus: vi.fn(),
  clearStaleSubscriptionId: vi.fn(),
}));
vi.mock('@/lib/billing/expire-open-checkouts', () => ({ expireOtherOpenCheckouts: vi.fn() }));
vi.mock('@/lib/billing/tenant-billing-ids', () => ({ getTenantBillingIds: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const ROUTES = [
  ['create-checkout-session', () => import('../create-checkout-session/route')],
  ['create-embedded-checkout', () => import('../create-embedded-checkout/route')],
  ['update-subscription', () => import('../update-subscription/route')],
  ['billing-portal', () => import('../billing-portal/route')],
] as const;

function requete(route: string): Request {
  return new Request(`http://localhost:3000/api/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-tenant-slug': 'demo' },
    body: JSON.stringify({ plan: 'pro', billingInterval: 'monthly' }),
  });
}

describe('paiement par carte ferme en production avec une cle de test', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_cle_factice');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(ROUTES)('%s renvoie 503 sans toucher Stripe', async (route, charger) => {
    const { POST } = await charger();
    const res = await POST(requete(route));

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'CARD_PAYMENT_UNAVAILABLE' });
    expect(createSession).not.toHaveBeenCalled();
    expect(updateSubscription).not.toHaveBeenCalled();
    expect(createPortalSession).not.toHaveBeenCalled();
    expect(limiterCheck).not.toHaveBeenCalled();
  });

  // Temoin negatif: la meme requete, cle live, passe le verrou (elle va plus loin).
  it.each(ROUTES)('%s laisse passer une cle live', async (route, charger) => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_cle_factice');
    const { POST } = await charger();
    const res = await POST(requete(route));

    expect(res.status).not.toBe(503);
    expect(limiterCheck).toHaveBeenCalled();
  });
});

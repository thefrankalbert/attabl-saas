import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Pourquoi ces tests. Le 2026-12-14, un proprietaire qui comparait mensuel et
 * annuel a atteint la limite de debit de la caisse. La route repondait 429
 * sans rien journaliser, et la page affichait "Le paiement ne s'est pas
 * charge" sans dire pourquoi. Chaque refus precoce doit donc:
 *   1. rendre un code stable que la page traduit;
 *   2. laisser une trace (statut, code, restaurant si connu), jamais l'e-mail.
 * Retirer le journal ou le code d'un refus fait echouer un test ci-dessous.
 */

const mockCheck = vi.fn();
vi.mock('@/lib/rate-limit', () => ({
  checkoutLimiter: { check: (...args: unknown[]) => mockCheck(...args) },
  getClientIp: () => '127.0.0.1',
}));

const mockSessionCreate = vi.fn();
vi.mock('@/lib/stripe/server', () => ({
  stripe: { checkout: { sessions: { create: (...a: unknown[]) => mockSessionCreate(...a) } } },
  getStripePriceId: () => 'price_test_123',
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));

// Importent le client service_role (`server-only`): remplaces ici, testes a part.
const mockResolveCheckoutTenant = vi.fn();
vi.mock('@/lib/billing/orange-money/guard', () => ({
  refuseIfPaidByOrangeMoney: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/billing/checkout-tenant', () => ({
  resolveCheckoutTenant: (...args: unknown[]) => mockResolveCheckoutTenant(...args),
}));
vi.mock('@/lib/billing/stale-subscription', () => ({
  retrieveStripeSubscriptionStatus: vi.fn(),
  clearStaleSubscriptionId: vi.fn(async () => undefined),
}));
const mockClassify = vi.fn();
vi.mock('@/lib/billing/existing-subscription', () => ({
  classifyExistingSubscription: (...args: unknown[]) => mockClassify(...args),
}));
vi.mock('@/lib/billing/expire-open-checkouts', () => ({
  expireOtherOpenCheckouts: vi.fn(async () => undefined),
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { POST } from '../create-embedded-checkout/route';
import { logger } from '@/lib/logger';

// Adresse construite a l'execution: aucune donnee personnelle en dur.
const EMAIL = ['patron', 'resto.test'].join('@');

function requete(body: unknown, brut?: string): Request {
  return new Request('http://localhost:3000/api/create-embedded-checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: brut ?? JSON.stringify(body),
  });
}

function tenantResolu() {
  return {
    ok: true,
    userId: 'user-1',
    email: EMAIL,
    tenant: {
      tenant_id: 'tenant-1',
      tenants: {
        name: 'Resto',
        country: 'TD',
        stripe_customer_id: null,
        stripe_subscription_id: 'sub_1',
        trial_ends_at: null,
        subscription_status: 'active',
        suspended_at: null,
        deleted_at: null,
      },
    },
  };
}

function warnsJournalises(): unknown[] {
  return vi.mocked(logger.warn).mock.calls.map((c) => c[1]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCheck.mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: 0 });
  mockResolveCheckoutTenant.mockResolvedValue(tenantResolu());
  mockClassify.mockResolvedValue({ kind: 'none' });
  mockSessionCreate.mockResolvedValue({ id: 'cs_1', client_secret: 'cs_secret_1' });
});

describe('POST /api/create-embedded-checkout: refus expliques et journalises', () => {
  it('limite de debit: 429 RATE_LIMITED, Retry-After tire de la fin de fenetre', async () => {
    mockCheck.mockResolvedValue({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 5 * 60_000,
    });
    const res = await POST(requete({ plan: 'pro' }));

    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'RATE_LIMITED' });
    const attente = Number(res.headers.get('Retry-After'));
    expect(attente).toBeGreaterThanOrEqual(299);
    expect(attente).toBeLessThanOrEqual(300);
    expect(warnsJournalises()).toContainEqual({ status: 429, code: 'RATE_LIMITED' });
    expect(mockResolveCheckoutTenant).not.toHaveBeenCalled();
  });

  it('limite en panne (fail-closed, reset 0): Retry-After de repli a 60 s', async () => {
    mockCheck.mockResolvedValue({ success: false, limit: 0, remaining: 0, reset: 0 });
    const res = await POST(requete({ plan: 'pro' }));

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('corps illisible: 400 INVALID_BODY', async () => {
    const res = await POST(requete(null, '{pas du json'));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_BODY' });
    expect(warnsJournalises()).toContainEqual({ status: 400, code: 'INVALID_BODY' });
  });

  it('plan inconnu: 400 INVALID_INPUT, message de validation conserve', async () => {
    const res = await POST(requete({ plan: 'gratuit' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Plan invalide. Choisissez starter, pro ou business.',
      code: 'INVALID_INPUT',
    });
    expect(warnsJournalises()).toContainEqual({ status: 400, code: 'INVALID_INPUT' });
  });

  it.each([
    [401, 'UNAUTHENTICATED', 'Non authentifie'],
    [403, 'MFA_REQUIRED', 'Double authentification requise'],
    [403, 'NOT_OWNER', 'Seul le propriétaire peut souscrire un abonnement.'],
    [403, 'NO_ACCESS', 'Accès refuse à ce restaurant'],
    [404, 'NOT_FOUND', 'Restaurant non trouve'],
    [409, 'TENANT_SUSPENDED', 'Ce restaurant est suspendu.'],
    [400, 'TENANT_AMBIGU', 'Précisez le restaurant a abonner.'],
  ])(
    'restaurant refuse %i %s: code et message rendus, refus journalise',
    async (status, code, error) => {
      mockResolveCheckoutTenant.mockResolvedValue({ ok: false, status, code, error });
      const res = await POST(requete({ plan: 'pro', tenantSlug: 'resto' }));

      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error, code });
      expect(warnsJournalises()).toContainEqual({ status, code });
      expect(mockSessionCreate).not.toHaveBeenCalled();
    },
  );

  it('abonnement deja actif: 409 EXISTING_SUBSCRIPTION, journalise avec le restaurant', async () => {
    mockClassify.mockResolvedValue({ kind: 'live' });
    const res = await POST(requete({ plan: 'pro' }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Ce tenant a déjà un abonnement actif. Utilisez le changement de plan.',
      code: 'EXISTING_SUBSCRIPTION',
    });
    expect(warnsJournalises()).toContainEqual({
      status: 409,
      code: 'EXISTING_SUBSCRIPTION',
      tenantId: 'tenant-1',
    });
    expect(mockSessionCreate).not.toHaveBeenCalled();
  });

  it('aucun journal de refus ne porte l adresse e-mail', async () => {
    mockClassify.mockResolvedValue({ kind: 'live' });
    await POST(requete({ plan: 'pro' }));
    mockResolveCheckoutTenant.mockResolvedValue({
      ok: false,
      status: 403,
      code: 'NOT_OWNER',
      error: 'x',
    });
    await POST(requete({ plan: 'pro' }));

    expect(vi.mocked(logger.warn)).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain(EMAIL);
  });

  it('temoin: une session creee ne journalise aucun refus', async () => {
    const res = await POST(requete({ plan: 'pro' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      clientSecret: 'cs_secret_1',
      timeZone: 'Africa/Ndjamena',
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

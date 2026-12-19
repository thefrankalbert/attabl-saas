import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';

/**
 * Faille du 2026-12-19: un checkout.session.completed du mode TEST (carte 4242),
 * signe pour de vrai, activait un abonnement en production. En production, un
 * evenement livemode=false est consomme sans rien lire ni ecrire. Signature
 * calculee par le vrai SDK, comme stripe.signature-reelle.test.ts.
 */

const SECRET = `whsec_${randomBytes(24).toString('hex')}`;

const { signature, tables, mockFrom } = vi.hoisted(() => ({
  signature: { value: null as string | null },
  tables: [] as string[],
  mockFrom: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({ from: mockFrom })) }));
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: (key: string) => (key === 'stripe-signature' ? signature.value : null),
  })),
}));
vi.mock('@/lib/stripe/server', async () => {
  const { default: VraiStripe } = await vi.importActual<typeof import('stripe')>('stripe');
  const vrai = new VraiStripe('cle-locale-sans-reseau');
  return { getStripe: () => vrai };
});

const handleEvent = vi.fn(async () => undefined);
vi.mock('@/services/stripe-webhook.service', () => ({
  createStripeWebhookService: () => ({ handleEvent }),
}));

import { POST } from '../stripe/route';

function corps(livemode: boolean): string {
  return JSON.stringify({
    id: 'evt_cs_1',
    object: 'event',
    type: 'checkout.session.completed',
    livemode,
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'cs_1', object: 'checkout.session', metadata: { tenant_id: 't1' } } },
  });
}

function envoyer(payload: string): Promise<Response> {
  signature.value = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return POST(
    new Request('https://attabl.com/api/webhooks/stripe', { method: 'POST', body: payload }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  tables.length = 0;
  vi.stubEnv('STRIPE_SECRET_KEY', 'cle-locale-sans-reseau');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  mockFrom.mockImplementation((table: string) => {
    tables.push(table);
    return {
      insert: () => ({
        select: () => ({ maybeSingle: async () => ({ data: { id: 'evt_cs_1' }, error: null }) }),
      }),
      update: () => ({ eq: async () => ({ error: null }) }),
      delete: () => ({ eq: async () => ({ error: null }) }),
    };
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('webhook Stripe: evenements du mode test en production', () => {
  it('production + livemode=false -> 200 ignore, rien lu ni ecrit, aucun traitement', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');

    const res = await envoyer(corps(false));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, ignored: 'test_mode' });
    expect(tables).toEqual([]);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('TEMOIN: production + livemode=true -> traite', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');

    const res = await envoyer(corps(true));

    expect(res.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
  });

  it('TEMOIN: hors production, livemode=false reste traite (banc, previews)', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');

    const res = await envoyer(corps(false));

    expect(res.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
  });
});

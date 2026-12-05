import { describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { handleCheckoutSessionCompleted } from '../checkout';
import { doublureBase, doublureStripe } from './banc-doublures';

/**
 * B90 (revue ligne par ligne, contre-audit C1) : `checkout.session.completed`.
 *   1. Une entree en impaye (Stripe `incomplete`, traduit `past_due`) depuis
 *      un statut sain doit poser `past_due_since` : sans cette date, le cron
 *      de gel (`.lt('past_due_since', ...)`) ne bornait jamais l'impaye.
 *   2. Une session SANS abonnement ne doit jamais effacer
 *      `stripe_subscription_id` d'un restaurant deja abonne.
 */

const TENANT_SAIN = {
  subscription_status: 'trial',
  suspended_at: null,
  deleted_at: null,
  freeze_reason: null,
};

function session(champs: Record<string, unknown>): Stripe.Checkout.Session {
  return { id: 'cs_1', customer: 'cus_1', ...champs } as unknown as Stripe.Checkout.Session;
}

describe('checkout.session.completed - B90', () => {
  it('essai puis abonnement incomplet (past_due): past_due_since est pose', async () => {
    const { supabase, ecritures } = doublureBase({ ...TENANT_SAIN, stripe_subscription_id: null });
    const { stripe, retrieve } = doublureStripe();
    retrieve.mockResolvedValue({ status: 'incomplete' });

    await handleCheckoutSessionCompleted(
      { supabase, stripe },
      session({ metadata: { tenant_id: 't1', plan: 'pro' }, subscription: 'sub_new' }),
    );

    expect(ecritures).toHaveLength(1);
    expect(ecritures[0].subscription_status).toBe('past_due');
    expect(typeof ecritures[0].past_due_since).toBe('string');
    expect(Number.isNaN(Date.parse(ecritures[0].past_due_since as string))).toBe(false);
  });

  it('temoin: abonnement actif, la borne d impaye est effacee (null)', async () => {
    const { supabase, ecritures } = doublureBase({ ...TENANT_SAIN, stripe_subscription_id: null });
    const { stripe, retrieve } = doublureStripe();
    retrieve.mockResolvedValue({ status: 'active' });

    await handleCheckoutSessionCompleted(
      { supabase, stripe },
      session({ metadata: { tenant_id: 't1', plan: 'pro' }, subscription: 'sub_new' }),
    );

    expect(ecritures[0].subscription_status).toBe('active');
    expect(ecritures[0].past_due_since).toBeNull();
    expect(ecritures[0].stripe_subscription_id).toBe('sub_new');
  });

  it('session sans abonnement sur un restaurant abonne: l abonnement n est pas efface', async () => {
    const { supabase, ecritures, filtresEcriture } = doublureBase({
      ...TENANT_SAIN,
      subscription_status: 'active',
      stripe_subscription_id: 'sub_old',
    });
    const { stripe } = doublureStripe();

    await handleCheckoutSessionCompleted(
      { supabase, stripe },
      session({ metadata: { tenant_id: 't1' }, subscription: null }),
    );

    expect(ecritures).toHaveLength(1);
    expect(ecritures[0]).not.toHaveProperty('stripe_subscription_id');
    // L'ecriture reste bornee a l'abonnement lu.
    expect(filtresEcriture).toContainEqual(['eq', 'stripe_subscription_id', 'sub_old']);
  });
});

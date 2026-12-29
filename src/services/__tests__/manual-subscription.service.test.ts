import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createManualSubscriptionService } from '../manual-subscription.service';

const END = '2027-01-10T09:00:00+00:00';

function admin(tables: Record<string, { data: unknown; error?: unknown }>): SupabaseClient {
  return {
    from: (table: string) => {
      const result = { error: null, ...tables[table] };
      const q: Record<string, unknown> = {
        maybeSingle: async () => result,
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const m of ['select', 'eq', 'is', 'order', 'limit']) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
}

const state = (tenant: Record<string, unknown>, wait: unknown, payments: unknown[] = []) =>
  createManualSubscriptionService(
    admin({
      tenants: { data: tenant },
      subscription_mm_payments: { data: payments },
      subscription_payment_waits: { data: wait },
    }),
  ).state('t1');

describe('state : ce que l apercu de la periode doit savoir', () => {
  it('attente en cours : son debut', async () => {
    const wait = { period_start: '2026-12-30T10:00:00+00:00', until: END };
    expect((await state({ trial_ends_at: END }, wait)).waitStart).toBe(wait.period_start);
  });

  it('attente dont la date n est plus celle de l essai, ou absente : ignoree', async () => {
    const wait = { period_start: '2026-12-30T10:00:00+00:00', until: '2027-01-05T09:00:00+00:00' };
    expect((await state({ trial_ends_at: END }, wait)).waitStart).toBeNull();
    expect((await state({ trial_ends_at: END }, null)).waitStart).toBeNull();
  });

  it('renouvellement garde ouvert : son debut, tant que la fin payee n a pas bouge', async () => {
    const wait = { period_start: '2027-01-14T10:00:00+00:00', until: 'x', renews_period_end: END };
    const at = (end: string) =>
      state({ trial_ends_at: null, subscription_current_period_end: end }, wait);
    expect((await at(END)).waitStart).toBe(wait.period_start);
    expect((await at('2027-02-10T09:00:00+00:00')).waitStart).toBeNull();
  });

  it('fin de periode venue d un paiement enregistre, ou non', async () => {
    const tenant = { subscription_current_period_end: END };
    // Une ancienne periode annuelle finissait plus tard : elle ne cache pas la bonne.
    const paid = await state(tenant, null, [
      { operator: 'orange_money', period_end: '2027-11-01T09:00:00+00:00', anchor_day: 1 },
      { operator: 'manual', period_end: END, anchor_day: 31 },
    ]);
    expect(paid).toMatchObject({ periodPaid: true, anchorDay: 31, paidBy: 'orange_money' });
    expect((await state(tenant, null)).periodPaid).toBe(false);
    expect((await state({ subscription_current_period_end: null }, null)).periodPaid).toBe(false);
  });

  it('attente illisible : erreur, jamais une fausse date', async () => {
    const service = createManualSubscriptionService(
      admin({
        tenants: { data: { trial_ends_at: END } },
        subscription_mm_payments: { data: [] },
        subscription_payment_waits: { data: null, error: { message: 'x' } },
      }),
    );
    await expect(service.state('t1')).rejects.toThrow('Abonnement illisible.');
  });
});

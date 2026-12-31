import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { dueDateOf, type DueContext, type DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import {
  collectedByMonth,
  countClients,
  countTrials,
  lateMoney,
  loadPlatformDashboard,
  mergeMovements,
  moneyWithin30Days,
  type AppliedPayment,
} from '../platform-dashboard.service';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const NOW = new Date('2026-12-31T10:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

const tenant = (id: string, row: Partial<PlatformTenantRow> = {}): PlatformTenantRow => ({
  id,
  name: `Resto ${id}`,
  slug: id,
  subscription_plan: 'pro',
  subscription_status: 'active',
  freeze_reason: null,
  trial_ends_at: null,
  subscription_current_period_end: null,
  stripe_subscription_id: null,
  is_active: true,
  deleted_at: null,
  suspended_at: null,
  suspend_reason: null,
  custom_domain: null,
  currency: 'XOF',
  created_at: '2026-10-05T09:00:00Z',
  ...row,
});

const payment = (row: Partial<AppliedPayment> = {}): AppliedPayment => ({
  tenant_id: 'a',
  operator: 'manual',
  amount: 150_000,
  received_amount: null,
  currency: 'XOF',
  payment_method: 'bank_transfer',
  decided_at: '2026-12-10T09:00:00Z',
  created_at: '2026-12-10T09:00:00Z',
  ...row,
});

/** L'echeance telle que la console la calcule, pas une forme inventee. */
function due(
  row: PlatformTenantRow,
  paid: { amount: number; currency?: string } | null = null,
  context: Partial<DueContext> = {},
): DueDate {
  const result = dueDateOf(
    { ...row, billing_interval: 'monthly' },
    {
      lastPayment: paid && {
        date: inDays(-20),
        currency: 'XOF',
        method: 'cash',
        reference: 'REF-001',
        months: 1,
        ...paid,
      },
      declaredPayment: false,
      keptOpen: null,
      contact: { email: null, phone: null },
      lastReminderAt: null,
      ...context,
    },
    NOW.getTime(),
  );
  if (!result) throw new Error('aucune echeance');
  return result;
}

const active = (id: string, end: number, row: Partial<PlatformTenantRow> = {}) =>
  tenant(id, { subscription_current_period_end: inDays(end), ...row });
const onTrial = (id: string, end: number) =>
  tenant(id, { subscription_status: 'trial', trial_ends_at: inDays(end) });
const frozen = (id: string, reason: string, row: Partial<PlatformTenantRow> = {}) =>
  tenant(id, { subscription_status: 'frozen', is_active: false, freeze_reason: reason, ...row });

beforeEach(() => vi.mocked(logger.error).mockClear());

describe('collectedByMonth', () => {
  it('additionne XOF et XAF, garde EUR et USD a part, sur douze mois', () => {
    const months = collectedByMonth(
      [
        payment({ amount: 150_000, currency: 'XOF' }),
        payment({ amount: 45_000, currency: 'XAF' }),
        payment({ amount: 9_900, currency: 'EUR' }),
        payment({ amount: 2_550, currency: 'USD' }),
        payment({ amount: 30_000, decided_at: '2026-01-01T00:00:00Z' }),
        // Hors des douze mois.
        payment({ amount: 777_000, decided_at: '2025-12-31T23:59:59Z' }),
      ],
      NOW,
    );
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: '2026-01', fcfa: 30_000, eur: 0, usd: 0 });
    expect(months[1]).toEqual({ month: '2026-02', fcfa: 0, eur: 0, usd: 0 });
    // A la main : 150 000 + 45 000 = 195 000.
    expect(months[11]).toEqual({ month: '2026-12', fcfa: 195_000, eur: 9_900, usd: 2_550 });
  });

  it('date un paiement par sa decision, sinon par sa creation', () => {
    const months = collectedByMonth(
      [
        payment({
          amount: 10_000,
          created_at: '2026-10-31T23:00:00Z',
          decided_at: '2026-11-02T08:00:00Z',
        }),
        payment({ amount: 7_000, created_at: '2026-10-31T23:59:59Z', decided_at: null }),
      ],
      NOW,
    );
    expect(months.find((m) => m.month === '2026-11')?.fcfa).toBe(10_000);
    expect(months.find((m) => m.month === '2026-10')?.fcfa).toBe(7_000);
  });

  it('compte le montant vraiment recu quand il differe du montant attendu', () => {
    const paid = payment({ amount: 150_000, received_amount: 100_000 });
    expect(collectedByMonth([paid], NOW)[11].fcfa).toBe(100_000);
    expect(mergeMovements([], [paid], [], [])[0].payment?.amount).toBe(100_000);
  });

  it('refuse une devise inconnue au lieu de fausser la somme', () => {
    expect(() => collectedByMonth([payment({ currency: 'GBP' })], NOW)).toThrow('GBP');
  });
});

describe('montants en retard et attendus', () => {
  const dues = [
    // En retard : 150 000 + 45 000 connus, une periode finie sans paiement connu, une carte refusee.
    due(active('fini', -2), { amount: 150_000 }),
    due(frozen('gele', 'mobile_money_unpaid'), { amount: 45_000, currency: 'XAF' }),
    due(active('sans-montant', -1)),
    due(onTrial('essai-fini', -1)),
    due(frozen('essai-gele', 'trial_expired')),
    due(active('carte-ko', 12, { subscription_status: 'past_due', stripe_subscription_id: 's' })),
    // Suspendu par ATTABL : rien a lui reclamer.
    due(active('suspendu', -5, { suspended_at: inDays(-1), is_active: false }), { amount: 999 }),
    // Sous 30 jours : 60 000 FCFA et 99 EUR, un essai garde ouvert, une carte.
    due(active('j5', 5), { amount: 60_000 }),
    due(active('j30', 30), { amount: 9_900, currency: 'EUR' }),
    due(onTrial('essai', 10)),
    due(onTrial('essai-loin', 40)),
    due(onTrial('essai-attendu', 8), null, {
      keptOpen: { method: 'cash', until: inDays(8), renewsPeriodEnd: null },
    }),
    due(active('carte', 20, { stripe_subscription_id: 's' }), { amount: 888 }),
    // Trop loin.
    due(active('j31', 31), { amount: 777 }),
  ];

  it('additionne le retard et dit ce qui manque', () => {
    expect(lateMoney(dues)).toEqual({
      restaurants: 4,
      amounts: { fcfa: 195_000, eur: 0, usd: 0 },
      unknown: 1,
      byCard: 1,
    });
  });

  it('additionne les 30 prochains jours, bornes comprises', () => {
    expect(moneyWithin30Days(dues, NOW)).toEqual({
      restaurants: 4,
      amounts: { fcfa: 60_000, eur: 9_900, usd: 0 },
      unknown: 1,
      byCard: 1,
    });
  });

  it('compte les essais a part : personne ne doit rien', () => {
    expect(countTrials(dues, NOW)).toEqual({ endedTrials: 2, trialsEndingWithin30Days: 1 });
    // Six essais finis, comme en production le 31/12 : aucun retard.
    const ended = Array.from({ length: 6 }, (_, i) => due(onTrial(`${i}`, -1 - i)));
    expect(lateMoney(ended)).toEqual({
      restaurants: 0,
      amounts: { fcfa: 0, eur: 0, usd: 0 },
      unknown: 0,
      byCard: 0,
    });
    expect(countTrials(ended, NOW).endedTrials).toBe(6);
  });

  it('essai dont le paiement est annonce : attendu, montant inconnu', () => {
    const declared = due(onTrial('annonce', -1), null, { declaredPayment: true });
    expect(moneyWithin30Days([declared], NOW)).toMatchObject({
      restaurants: 1,
      amounts: null,
      unknown: 1,
    });
    expect(countTrials([declared], NOW)).toEqual({ endedTrials: 0, trialsEndingWithin30Days: 0 });
  });

  it('compte un paiement annonce meme si sa date est passee', () => {
    const declared = due(active('annonce', -1), { amount: 25_000 }, { declaredPayment: true });
    expect(lateMoney([declared]).restaurants).toBe(0);
    expect(moneyWithin30Days([declared], NOW).amounts?.fcfa).toBe(25_000);
  });

  it('compte une attente de 30 jours des le premier jour', () => {
    const until = '2027-01-30T23:59:00Z';
    const row = active('garde', -1);
    const kept = due(
      row,
      { amount: 150_000 },
      {
        keptOpen: {
          method: 'bank_transfer',
          until,
          renewsPeriodEnd: row.subscription_current_period_end,
        },
      },
    );
    expect(kept.daysLeft).toBe(31);
    expect(moneyWithin30Days([kept], NOW).amounts?.fcfa).toBe(150_000);
    // Garde ouvert n'est pas paye.
    const counts = countClients([row], [kept], NOW);
    expect([counts.paying, counts.unpaid]).toEqual([0, 1]);
  });

  it('rend inconnu, jamais zero, quand aucun montant ne se connait', () => {
    expect(lateMoney([due(active('x', -1))])).toEqual({
      restaurants: 1,
      amounts: null,
      unknown: 1,
      byCard: 0,
    });
    expect(lateMoney([]).amounts).toEqual({ fcfa: 0, eur: 0, usd: 0 });
  });
});

describe('countClients', () => {
  it('range chaque restaurant dans un seul groupe', () => {
    const paid = { amount: 1 };
    const cases: [PlatformTenantRow, DueDate | null][] = [
      ...[active('paye', 20), active('bientot', 3)].map(
        (t) => [t, due(t, paid)] as [PlatformTenantRow, DueDate],
      ),
      ...[
        active('carte', 20, { stripe_subscription_id: 's' }),
        onTrial('essai', 10),
        // Carte refusee : pas un client payant.
        active('refusee', 20, { subscription_status: 'past_due', stripe_subscription_id: 's' }),
        frozen('gele', 'trial_expired'),
        onTrial('essai-fini', -1),
        // Actif, aucun paiement connu.
        active('sans-preuve', 20),
        tenant('sans-date'),
      ].map((t) => [t, due(t)] as [PlatformTenantRow, DueDate]),
      [tenant('resilie', { subscription_status: 'cancelled', is_active: false }), null],
      [tenant('corbeille', { deleted_at: inDays(-1), created_at: inDays(-2) }), null],
    ];
    const late = active('retard', -2, { created_at: '2026-12-01T00:00:00Z' });
    cases.push([late, due(late, paid)]);
    const counts = countClients(
      cases.map(([t]) => t),
      cases.flatMap(([, d]) => (d ? [d] : [])),
      NOW,
    );
    expect(counts).toEqual({
      paying: 3,
      trial: 1,
      unpaid: 2,
      closed: 3,
      unknown: 2,
      arrivedThisMonth: 1,
    });
    // Onze restaurants hors corbeille, tous ranges.
    expect(counts.paying + counts.trial + counts.unpaid + counts.closed + counts.unknown).toBe(11);
  });
});

describe('mergeMovements', () => {
  it('melange les sources, la plus recente d abord, vingt au plus', () => {
    const list = mergeMovements(
      [
        tenant('a', { created_at: '2026-12-01T08:00:00Z' }),
        tenant('b', { created_at: '2026-11-01T08:00:00Z', deleted_at: '2026-12-30T08:00:00Z' }),
      ],
      [
        payment({
          decided_at: '2026-12-20T08:00:00Z',
          payment_method: null,
          operator: 'orange_money',
        }),
      ],
      [
        {
          action: 'suspend_tenant',
          target_id: 'a',
          created_at: '2026-12-28T10:31:00+00:00',
          metadata: null,
        },
        {
          action: 'unsuspend_tenant',
          target_id: 'inconnu',
          created_at: '2026-12-29T08:00:00Z',
          metadata: { open: false },
        },
      ],
      [{ tenant_id: 'a', opened_at: '2026-12-25T08:00:00Z', until: '2027-01-05T23:59:00Z' }],
    );
    expect(list.map((m) => m.kind)).toEqual([
      'trashed',
      'unblocked',
      'blocked',
      'kept_open',
      'payment',
      'arrived',
      'arrived',
    ]);
    expect(list[1]).toMatchObject({ tenantName: null, stillClosed: true });
    expect(list[2]).toMatchObject({
      stillClosed: false,
      at: '2026-12-28T10:31:00.000Z',
      tenantName: 'Resto a',
    });
    expect(list[3].keptOpenUntil).toBe('2027-01-05T23:59:00.000Z');
    expect(list[4].payment).toEqual({ amount: 150_000, currency: 'XOF', method: 'orange_money' });
    expect(
      mergeMovements(
        Array.from({ length: 30 }, (_, i) => tenant(`${i}`)),
        [],
        [],
        [],
      ),
    ).toHaveLength(20);
  });
});

describe('loadPlatformDashboard', () => {
  type Row = Record<string, unknown>;
  function fakeAdmin(tables: Record<string, Row[]>, failing?: string) {
    const calls: unknown[][] = [];
    const from = (table: string) => {
      const query: Row = {};
      for (const m of ['select', 'eq', 'or', 'in', 'not', 'order', 'limit', 'abortSignal']) {
        query[m] = (...args: unknown[]) => {
          calls.push([table, m, ...args]);
          return query;
        };
      }
      query.then = (resolve: (v: unknown) => unknown) =>
        resolve(
          table === failing
            ? { data: null, error: { message: 'boom' } }
            : { data: tables[table] ?? [], error: null },
        );
      return query;
    };
    return { admin: { from } as unknown as SupabaseClient, calls };
  }

  it('lit les seuls paiements appliques des douze mois', async () => {
    const { admin, calls } = fakeAdmin({
      subscription_mm_payments: [payment() as unknown as Row],
    });
    const result = await loadPlatformDashboard(admin, [], [], NOW);
    expect(result.limits).toEqual({
      cardPaymentsExcluded: true,
      manualRefundsNotDeducted: true,
      internalAccountsIncluded: true,
      automaticClosuresMissing: true,
    });
    expect(result.collected?.[11].fcfa).toBe(150_000);
    expect(result.late?.amounts).toEqual({ fcfa: 0, eur: 0, usd: 0 });
    expect(calls).toContainEqual(['subscription_mm_payments', 'eq', 'status', 'applied']);
    expect(calls).toContainEqual([
      'subscription_mm_payments',
      'or',
      'decided_at.gte."2025-12-31T00:00:00.000Z",and(decided_at.is.null,created_at.gte."2025-12-31T00:00:00.000Z")',
    ]);
  });

  it('lit les derniers gestes, pas les premiers', async () => {
    const { admin, calls } = fakeAdmin({});
    await loadPlatformDashboard(admin, [], [], NOW);
    for (const [table, column] of [
      ['platform_audit_log', 'created_at'],
      ['subscription_payment_waits', 'opened_at'],
    ]) {
      expect(calls).toContainEqual([table, 'order', column, { ascending: false }]);
      expect(calls).toContainEqual([table, 'limit', 20]);
    }
  });

  it('un paiement illisible rend null, sans emporter les autres blocs', async () => {
    const { admin } = fakeAdmin({}, 'subscription_mm_payments');
    const result = await loadPlatformDashboard(admin, [], [], NOW);
    expect(result.collected).toBeNull();
    expect(result.movements).toBeNull();
    expect(result.clients).not.toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it.each(['platform_audit_log', 'subscription_payment_waits'])(
    '%s illisible : les mouvements seuls sont null',
    async (table) => {
      const { admin } = fakeAdmin({}, table);
      const result = await loadPlatformDashboard(admin, [], [], NOW);
      expect(result.movements).toBeNull();
      expect(result.collected).toHaveLength(12);
    },
  );

  it('restaurants ou echeances non lus : null, jamais zero', async () => {
    const { admin } = fakeAdmin({});
    const noDues = await loadPlatformDashboard(admin, [], null, NOW);
    expect([noDues.late, noDues.expectedWithin30Days, noDues.clients]).toEqual([null, null, null]);
    expect([noDues.endedTrials, noDues.trialsEndingWithin30Days]).toEqual([null, null]);
    expect(noDues.movements).toEqual([]);
    const noTenants = await loadPlatformDashboard(admin, null, [], NOW);
    expect([noTenants.clients, noTenants.movements]).toEqual([null, null]);
  });

  it('une liste coupee a 1000 lignes rend null au lieu d une somme fausse', async () => {
    const { admin } = fakeAdmin({
      subscription_mm_payments: Array.from({ length: 1000 }, () => payment() as unknown as Row),
    });
    expect((await loadPlatformDashboard(admin, [], [], NOW)).collected).toBeNull();
  });
});

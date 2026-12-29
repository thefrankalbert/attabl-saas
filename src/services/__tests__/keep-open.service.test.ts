import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isTrialLapsed, tenantLockReason } from '@/lib/billing/tenant-lock';
import { keepOpenSchema, type KeepOpenInput } from '@/lib/validations/keep-open.schema';
import { createKeepOpenService, loadKeepOpenCounts } from '../keep-open.service';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const ID = '3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f';
const NOW = new Date('2026-12-29T10:00:00.000Z');
const actor = { userId: 'super-1', email: 'boss@attabl.com' };
const input: KeepOpenInput = {
  tenantId: ID,
  days: 15,
  method: 'bank_transfer',
  note: 'Virement annonce',
};

const gele = {
  name: 'Hotel',
  slug: 'hotel',
  is_active: false,
  subscription_status: 'frozen',
  freeze_reason: 'trial_expired',
  trial_ends_at: '2026-12-27T00:00:00.000Z',
  stripe_subscription_id: null,
  suspended_at: null,
  deleted_at: null,
};

function makeAdmin(
  row: Record<string, unknown> | null,
  { count = 1, auditError = null as unknown, writeError = null as unknown } = {},
) {
  const updates: Array<Record<string, unknown>> = [];
  const filters: unknown[][] = [];
  const audits: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    if (table === 'platform_audit_log') {
      return {
        insert: async (p: Record<string, unknown>) => {
          audits.push(p);
          return { error: auditError };
        },
      };
    }
    const read = { eq: () => read, maybeSingle: async () => ({ data: row, error: null }) };
    return {
      select: () => read,
      update: (payload: Record<string, unknown>) => {
        updates.push(payload);
        const term: Record<string, unknown> = {
          then: (res: (v: unknown) => unknown) =>
            Promise.resolve({ error: writeError, count }).then(res),
        };
        for (const m of ['eq', 'is', 'or']) {
          term[m] = (...args: unknown[]) => {
            filters.push([m, ...args]);
            return term;
          };
        }
        return term;
      },
    };
  };
  return { client: { from } as unknown as SupabaseClient, updates, filters, audits };
}

describe('keepOpen', () => {
  it('rouvre un essai termine jusqu a la date choisie et journalise avant et apres', async () => {
    const { client, updates, filters, audits } = makeAdmin(gele);
    const res = await createKeepOpenService(client).keepOpen(input, actor, NOW);

    const until = '2027-01-13T10:00:00.000Z';
    expect(res).toEqual({ until });
    expect(updates).toEqual([
      { subscription_status: 'trial', is_active: true, freeze_reason: null, trial_ends_at: until },
    ]);
    expect(filters).toContainEqual(['eq', 'id', ID]);
    expect(audits[0]).toMatchObject({
      actor_user_id: 'super-1',
      action: 'keep_open_tenant',
      tenant_id: ID,
      reason: 'Virement annonce',
      metadata: {
        expected_method: 'bank_transfer',
        days: 15,
        reopened_at: NOW.toISOString(),
        previous: {
          subscription_status: 'frozen',
          freeze_reason: 'trial_expired',
          trial_ends_at: gele.trial_ends_at,
        },
        next: { subscription_status: 'trial', trial_ends_at: until },
      },
    });
  });

  it('les commandes repartent aussitot, et seulement jusqu a la date choisie', async () => {
    const { client, updates } = makeAdmin(gele);
    const { until } = await createKeepOpenService(client).keepOpen(input, actor, NOW);
    const apres = { ...gele, ...updates[0] };
    const fin = new Date(until).getTime();

    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOW);
      expect(tenantLockReason(gele)).not.toBeNull();
      expect(tenantLockReason(apres)).toBeNull();
      vi.setSystemTime(fin + 1000);
      expect(tenantLockReason(apres)).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
    // La condition du gel de la nuit, veille et lendemain de la date.
    expect(isTrialLapsed(apres, fin - 1000)).toBe(false);
    expect(isTrialLapsed(apres, fin + 1000)).toBe(true);
  });

  it.each([
    ['supprime', { deleted_at: '2026-12-28T00:00:00Z' }, /corbeille/],
    ['suspendu', { suspended_at: '2026-12-28T00:00:00Z' }, /suspendu/],
    ['en essai mais ferme', { subscription_status: 'trial', freeze_reason: null }, /suspendu/],
    ['en litige', { freeze_reason: 'dispute' }, /litige/],
    ['facture carte impayee', { freeze_reason: 'stripe_unpaid' }, /impayée/],
    ['impaye carte depasse', { freeze_reason: 'past_due_overdue' }, /impayée/],
    ['en retard', { subscription_status: 'past_due', freeze_reason: null }, /impayée/],
    ['abonnement carte', { stripe_subscription_id: 'sub_1' }, /abonnement par carte/],
    ['deja paye', { subscription_status: 'active', freeze_reason: null }, /déjà actif/],
    ['periode non renouvelee', { freeze_reason: 'mobile_money_unpaid' }, /Abonnement/],
    ['rembourse', { freeze_reason: 'refund' }, /Abonnement/],
    ['gel sans cause', { freeze_reason: null }, /Abonnement/],
    ['resilie', { subscription_status: 'cancelled', freeze_reason: null }, /Abonnement/],
  ])('refuse un restaurant %s sans rien ecrire', async (_nom, patch, message) => {
    const { client, updates, audits } = makeAdmin({ ...gele, ...patch });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      message,
    );
    expect(updates).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('ne raccourcit jamais un essai en cours', async () => {
    const { client, updates } = makeAdmin({
      ...gele,
      is_active: true,
      subscription_status: 'trial',
      freeze_reason: null,
      trial_ends_at: '2027-01-13T10:00:00.000Z',
    });
    const service = createKeepOpenService(client);
    await expect(service.keepOpen({ ...input, days: 7 }, actor, NOW)).rejects.toThrow(/plus tard/);
    expect(updates).toEqual([]);
    await service.keepOpen({ ...input, days: 30 }, actor, NOW);
    expect(updates).toHaveLength(1);
  });

  it('l ecriture rejoue toute la garde (paiement ou suspension entre-temps)', async () => {
    const { client, filters, audits } = makeAdmin(gele, { count: 0 });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      /vient de changer/,
    );
    expect(filters).toEqual([
      ['eq', 'id', ID],
      ['eq', 'subscription_status', 'frozen'],
      ['is', 'deleted_at', null],
      ['is', 'suspended_at', null],
      ['is', 'stripe_subscription_id', null],
      ['or', 'freeze_reason.is.null,freeze_reason.eq.trial_expired'],
      ['eq', 'trial_ends_at', gele.trial_ends_at],
    ]);
    // Le journal, ecrit avant, dit aussi que rien ne s'est ouvert.
    expect(audits.map((a) => a.action)).toEqual(['keep_open_tenant', 'keep_open_tenant_failed']);
  });

  it('sans journal, rien ne s ouvre', async () => {
    const { client, updates } = makeAdmin(gele, { auditError: { message: 'x' } });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      /journal/,
    );
    expect(updates).toEqual([]);
  });

  it('restaurant introuvable et erreur d ecriture', async () => {
    await expect(
      createKeepOpenService(makeAdmin(null).client).keepOpen(input, actor, NOW),
    ).rejects.toThrow('Restaurant introuvable');
    const { client, audits } = makeAdmin(gele, { writeError: { message: 'x' } });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      /rouvert/,
    );
    expect(audits.at(-1)?.action).toBe('keep_open_tenant_failed');
  });
});

describe('loadKeepOpenCounts', () => {
  const lecture = (data: unknown, error: unknown = null) => {
    const q = { select: () => q, in: () => q, order: async () => ({ data, error }) };
    return { from: () => q } as unknown as SupabaseClient;
  };
  it('compte par restaurant, sans les ouvertures qui ont echoue', async () => {
    const rows = [
      { tenant_id: 'a', action: 'keep_open_tenant_failed' },
      { tenant_id: 'a', action: 'keep_open_tenant' },
      { tenant_id: 'a', action: 'keep_open_tenant' },
      { tenant_id: 'b', action: 'keep_open_tenant' },
      { tenant_id: null, action: 'keep_open_tenant' },
    ];
    expect(await loadKeepOpenCounts(lecture(rows))).toEqual({ a: 1, b: 1 });
  });
  it('une lecture en echec ne se lit pas comme zero', async () => {
    await expect(loadKeepOpenCounts(lecture(null, { message: 'x' }))).rejects.toThrow('illisible');
  });
});

describe('keepOpenSchema', () => {
  it.each([7, 15, 30])('accepte %i jours', (days) => {
    expect(keepOpenSchema.safeParse({ ...input, days }).success).toBe(true);
  });
  it.each([
    ['duree libre', { days: 365 }],
    ['moyen absent', { method: undefined }],
    ['moyen inconnu', { method: 'troc' }],
    ['identifiant invalide', { tenantId: 'x' }],
    ['note trop longue', { note: 'a'.repeat(501) }],
  ])('refuse: %s', (_nom, patch) => {
    expect(keepOpenSchema.safeParse({ ...input, ...patch }).success).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isTrialLapsed, tenantLockReason } from '@/lib/billing/tenant-lock';
import { keepOpenSchema, type KeepOpenInput } from '@/lib/validations/keep-open.schema';
import { createKeepOpenService, loadKeepOpenCounts, loadRenewalWaits } from '../keep-open.service';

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
  subscription_current_period_end: null,
  stripe_subscription_id: null,
  suspended_at: null,
  deleted_at: null,
};

function makeAdmin(
  row: Record<string, unknown> | null,
  {
    outcome = { outcome: 'kept_open', until: '2027-01-13T10:00:00+00:00' } as unknown,
    rpcError = null as unknown,
  } = {},
) {
  const rpc = vi.fn(async () => ({ data: outcome, error: rpcError }));
  const read = { eq: () => read, maybeSingle: async () => ({ data: row, error: null }) };
  return {
    client: { from: () => ({ select: () => read }), rpc } as unknown as SupabaseClient,
    rpc,
  };
}

describe('keepOpen', () => {
  // Ouverture, attente et journal se font dans keep_subscription_open : prouves
  // en base par supabase/tests/rls/paiement_attendu_abonnement.test.sql.
  it('demande a la base de garder le restaurant ouvert', async () => {
    const { client, rpc } = makeAdmin(gele);
    const res = await createKeepOpenService(client).keepOpen(input, actor, NOW);
    expect(res).toEqual({ until: '2027-01-13T10:00:00.000Z' });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('keep_subscription_open', {
      p_tenant_id: ID,
      p_days: 15,
      p_method: 'bank_transfer',
      p_note: 'Virement annonce',
      p_actor: 'super-1',
      p_actor_email: 'boss@attabl.com',
      p_ip: null,
      p_user_agent: null,
      p_now: NOW.toISOString(),
    });
  });

  it('les commandes repartent aussitot, et seulement jusqu a la date choisie', async () => {
    const { until } = await createKeepOpenService(makeAdmin(gele).client).keepOpen(
      input,
      actor,
      NOW,
    );
    // Etat ecrit par la fonction SQL.
    const apres = {
      ...gele,
      subscription_status: 'trial',
      is_active: true,
      freeze_reason: null,
      trial_ends_at: until,
    };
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
    [
      'en essai avec une cause de gel',
      { subscription_status: 'trial', is_active: true, freeze_reason: 'refund' },
      /Abonnement/,
    ],
    ['en litige', { freeze_reason: 'dispute' }, /litige/],
    ['facture carte impayee', { freeze_reason: 'stripe_unpaid' }, /impayée/],
    ['impaye carte depasse', { freeze_reason: 'past_due_overdue' }, /impayée/],
    ['en retard', { subscription_status: 'past_due', freeze_reason: null }, /impayée/],
    ['abonnement carte', { stripe_subscription_id: 'sub_1' }, /abonnement par carte/],
    [
      'deja paye',
      {
        subscription_status: 'active',
        is_active: true,
        freeze_reason: null,
        subscription_current_period_end: '2027-01-05T10:00:01.000Z',
      },
      /déjà actif/,
    ],
    [
      'actif sans date payee',
      { subscription_status: 'active', is_active: true, freeze_reason: null },
      /déjà actif/,
    ],
    ['actif mais ferme', { subscription_status: 'active', freeze_reason: null }, /suspendu/],
    ['rembourse', { freeze_reason: 'refund' }, /Abonnement/],
    ['gel sans cause', { freeze_reason: null }, /Abonnement/],
    ['resilie', { subscription_status: 'cancelled', freeze_reason: null }, /Abonnement/],
  ])('refuse un restaurant %s sans rien ecrire', async (_nom, patch, message) => {
    const { client, rpc } = makeAdmin({ ...gele, ...patch });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      message,
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['finit dans 7 jours', 'active', null, '2027-01-05T10:00:00.000Z'],
    ['vient de finir', 'active', null, '2026-12-28T10:00:00.000Z'],
    ['gele faute de renouvellement', 'frozen', 'mobile_money_unpaid', '2026-12-20T10:00:00.000Z'],
  ])('periode payee qui %s : gardee ouverte', async (_nom, status, freeze_reason, end) => {
    const { client, rpc } = makeAdmin({
      ...gele,
      subscription_status: status,
      is_active: status === 'active',
      freeze_reason,
      subscription_current_period_end: end,
    });
    await createKeepOpenService(client).keepOpen(input, actor, NOW);
    expect(rpc).toHaveBeenCalledOnce();
  });

  it('refuse une date choisie avant la fin de la periode payee', async () => {
    const { client, rpc } = makeAdmin({
      ...gele,
      subscription_status: 'active',
      is_active: true,
      freeze_reason: null,
      subscription_current_period_end: '2027-01-05T10:00:00.000Z',
    });
    await expect(
      createKeepOpenService(client).keepOpen({ ...input, days: 7 }, actor, NOW),
    ).rejects.toThrow(/période payée .* plus tard/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('ne raccourcit jamais un essai en cours', async () => {
    const { client, rpc } = makeAdmin({
      ...gele,
      is_active: true,
      subscription_status: 'trial',
      freeze_reason: null,
      trial_ends_at: '2027-01-13T10:00:00.000Z',
    });
    const service = createKeepOpenService(client);
    await expect(service.keepOpen({ ...input, days: 7 }, actor, NOW)).rejects.toThrow(/plus tard/);
    expect(rpc).not.toHaveBeenCalled();
    await service.keepOpen({ ...input, days: 30 }, actor, NOW);
    expect(rpc).toHaveBeenCalledOnce();
  });

  it.each(['tenant_suspended', 'stripe_still_active', 'nothing_to_wait', 'tenant_not_found'])(
    'etat change entre la lecture et l ecriture (%s) : le dit, sans annoncer d ouverture',
    async (outcome) => {
      const { client } = makeAdmin(gele, { outcome: { outcome } });
      await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
        /vient de changer/,
      );
    },
  );

  it('restaurant introuvable et erreur d ecriture', async () => {
    await expect(
      createKeepOpenService(makeAdmin(null).client).keepOpen(input, actor, NOW),
    ).rejects.toThrow('Restaurant introuvable');
    const { client } = makeAdmin(gele, { outcome: null, rpcError: { message: 'x' } });
    await expect(createKeepOpenService(client).keepOpen(input, actor, NOW)).rejects.toThrow(
      /rouvert/,
    );
  });
});

describe('loadRenewalWaits', () => {
  const lecture = (data: unknown, error: unknown = null) => {
    const q = { select: () => q, is: () => q, not: async () => ({ data, error }) };
    return { from: () => q } as unknown as SupabaseClient;
  };
  it('rend l attente de chaque restaurant, ou une erreur', async () => {
    const wait = { until: '2027-01-13', renews_period_end: '2026-12-28' };
    expect(await loadRenewalWaits(lecture([{ tenant_id: 'a', ...wait }]))).toEqual({ a: wait });
    await expect(loadRenewalWaits(lecture(null, { message: 'x' }))).rejects.toThrow('illisibles');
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

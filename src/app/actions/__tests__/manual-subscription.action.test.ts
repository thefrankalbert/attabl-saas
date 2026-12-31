import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthError } from '@/lib/auth/get-session';

/**
 * Activation manuelle d'un abonnement (console super admin).
 *
 * Les regles d'argent (debut a la fin de l'essai ou de la periode en cours,
 * idempotence, refus Stripe, gel a J+3) vivent dans la fonction SQL
 * `manual_activate_subscription` et sont prouvees contre un vrai Postgres par
 * supabase/tests/rls/activation_manuelle_abonnement.test.sql. Ici : la garde
 * super administrateur, la validation Zod, ce qui part a la base et la
 * traduction de chaque issue. Chaque refus a son temoin qui passe.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
const forwarded = vi.hoisted(() => ({ value: '203.0.113.7, 10.0.0.1' }));
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({ 'x-forwarded-for': forwarded.value, 'user-agent': 'Mozilla/5.0 test' }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const requireSuperAdmin = vi.fn();
vi.mock('@/lib/auth/require-super-admin', () => ({
  requireSuperAdmin: (...args: unknown[]) => requireSuperAdmin(...args),
}));
const clearDead = vi.fn<(id: string) => Promise<void>>(async () => {});
vi.mock('@/lib/billing/orange-money/clear-dead-stripe', () => ({
  clearDeadStripeSubscription: (id: string) => clearDead(id),
}));
const closeCheckouts = vi.fn<(id: string) => Promise<void>>(async () => {});
vi.mock('@/lib/billing/orange-money/close-card-checkouts', () => ({
  closeCardCheckoutsAfterOrangeMoney: (id: string) => closeCheckouts(id),
}));

const rpc = vi.fn();
// Les declarations en base, filtrees comme le demande la requete.
const mm = vi.hoisted(() => ({
  rows: [] as Record<string, string>[],
  error: null as { message: string } | null,
}));
const from = () => {
  let rows = mm.rows;
  const q = {
    select: () => q,
    eq: (c: string, v: string) => ((rows = rows.filter((r) => r[c] === v)), q),
    in: (c: string, v: string[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
    limit: async () => (mm.error ? { data: null, error: mm.error } : { data: rows, error: null }),
  };
  return q;
};
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc, from }) }));

const { actionManualActivateSubscription } = await import('../mobile-money-admin');

const TENANT = '22222222-2222-4222-a222-222222222222';
const VALID = {
  tenantId: TENANT,
  plan: 'business',
  months: 1,
  amount: 120000,
  currency: 'XOF',
  method: 'cash',
  reference: 'recu-2026-001',
  note: 'paye au comptoir',
};

beforeEach(() => {
  vi.clearAllMocks();
  mm.rows = [];
  mm.error = null;
  requireSuperAdmin.mockResolvedValue({ user: { id: 'super-1', email: 'super@attabl.test' } });
  rpc.mockResolvedValue({
    data: { outcome: 'applied', period_end: '2027-02-10T09:00:00+00:00' },
    error: null,
  });
});

describe('actionManualActivateSubscription', () => {
  it('temoin : super administrateur, entree valide -> la fonction SQL est appelee', async () => {
    const res = await actionManualActivateSubscription(VALID);
    expect(res).toEqual({ success: true, periodEnd: '2027-02-10T09:00:00+00:00' });
    expect(requireSuperAdmin).toHaveBeenCalledWith({ recentWithinSeconds: expect.any(Number) });
    expect(rpc).toHaveBeenCalledWith(
      'manual_activate_subscription',
      expect.objectContaining({
        p_tenant_id: TENANT,
        p_plan: 'business',
        p_months: 1,
        p_amount: 120000,
        p_currency: 'XOF',
        p_method: 'cash',
        p_ref: 'RECU-2026-001',
        p_actor: 'super-1',
        p_ip: '203.0.113.7',
        p_user_agent: 'Mozilla/5.0 test',
      }),
    );
    expect(clearDead).toHaveBeenCalledWith(TENANT);
    expect(closeCheckouts).toHaveBeenCalledWith(TENANT);
  });

  it.each(['pending', 'needs_review'])(
    'declaration Orange Money %s : refus, rien n est ecrit',
    async (status) => {
      mm.rows = [{ tenant_id: TENANT, status }];
      const res = await actionManualActivateSubscription(VALID);
      expect(res).toEqual({ error: "Confirmez ou refusez d'abord le paiement Orange Money." });
      expect(clearDead).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it('saisie deja enregistree rejouee : la base repond, malgre une declaration arrivee depuis', async () => {
    const recu = { tenant_id: TENANT, operator: 'manual', status: 'applied' };
    mm.rows = [
      { tenant_id: TENANT, status: 'pending' },
      { ...recu, transaction_ref: 'RECU-2026-001' },
    ];
    rpc.mockResolvedValueOnce({ data: { outcome: 'already_applied' }, error: null });
    expect(await actionManualActivateSubscription(VALID)).toMatchObject({ alreadyApplied: true });
    // Temoins : autre reference, ou meme reference chez un autre restaurant.
    for (const autre of [{ transaction_ref: 'AUTRE-01' }, { tenant_id: 'autre' }]) {
      mm.rows = [mm.rows[0], { ...recu, transaction_ref: 'RECU-2026-001', ...autre }];
      expect((await actionManualActivateSubscription(VALID)).error).toMatch(
        /^Confirmez ou refusez/,
      );
    }
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('declarations illisibles : refus avec une erreur, jamais de passage', async () => {
    mm.error = { message: 'boom' };
    const res = await actionManualActivateSubscription(VALID);
    expect(res.success).toBeUndefined();
    expect(res.error).toContain('Orange Money illisibles');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('declaration deja tranchee, ou d un autre restaurant : ne bloque pas', async () => {
    mm.rows = [
      { tenant_id: TENANT, status: 'refused' },
      { tenant_id: TENANT, status: 'applied' },
      { tenant_id: 'autre', status: 'pending' },
    ];
    expect((await actionManualActivateSubscription(VALID)).success).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('refuse un non super administrateur, sans rien ecrire', async () => {
    requireSuperAdmin.mockRejectedValue(
      new AuthError('Accès réservé au super administrateur', 403),
    );
    const res = await actionManualActivateSubscription(VALID);
    expect(res.error).toBe('Accès réservé au super administrateur');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuse sans code TOTP recent et le dit a l interface (reverification)', async () => {
    requireSuperAdmin.mockRejectedValue(
      new AuthError('Confirmez votre identite', 401, 'reverification_requise'),
    );
    const res = await actionManualActivateSubscription(VALID);
    expect(res.code).toBe('reverification_requise');
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['duree hors liste', { months: 2 }],
    ['montant nul', { amount: 0 }],
    ['montant decimal', { amount: 10.5 }],
    ['devise inconnue', { currency: 'GBP' }],
    ['formule enterprise', { plan: 'enterprise' }],
    ['moyen inconnu', { method: 'cheque' }],
    ['reference trop courte', { reference: 'AB1' }],
    ['reference avec espace', { reference: 'RECU 2026 001' }],
    ['note avec balise', { note: '<script>' }],
    ['note trop longue', { note: 'x'.repeat(501) }],
    ['restaurant non uuid', { tenantId: 'radisson' }],
  ])('Zod refuse : %s', async (_label, patch) => {
    const res = await actionManualActivateSubscription({ ...VALID, ...patch });
    expect(res.success).toBeUndefined();
    expect(res.error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('temoin Zod : 12 mois en EUR (centimes), sans note, passe', async () => {
    const res = await actionManualActivateSubscription({
      ...VALID,
      months: '12',
      amount: '39900',
      currency: 'EUR',
      method: 'bank_transfer',
      note: undefined,
    });
    expect(res.success).toBe(true);
    expect(rpc).toHaveBeenCalledWith(
      'manual_activate_subscription',
      expect.objectContaining({ p_months: 12, p_amount: 39900, p_note: null }),
    );
  });

  it('rejeu de la meme reference : succes sans nouvelle ecriture cote serveur', async () => {
    rpc.mockResolvedValue({
      data: { outcome: 'already_applied', period_end: '2027-02-10T09:00:00+00:00' },
      error: null,
    });
    const res = await actionManualActivateSubscription(VALID);
    expect(res).toEqual({
      success: true,
      alreadyApplied: true,
      periodEnd: '2027-02-10T09:00:00+00:00',
    });
    expect(closeCheckouts).not.toHaveBeenCalled();
  });

  it('abonnement Stripe vivant : refus explicite, pas de fermeture des paiements carte', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'stripe_still_active' }, error: null });
    const res = await actionManualActivateSubscription(VALID);
    expect(res.error).toMatch(/Stripe/);
    expect(res.success).toBeUndefined();
    expect(closeCheckouts).not.toHaveBeenCalled();
  });

  it('reference d un autre restaurant : refus', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'ref_used' }, error: null });
    const res = await actionManualActivateSubscription(VALID);
    expect(res.error).toBe('Cette référence a déjà servi pour un autre restaurant.');
  });

  it('meme reference, autres parametres : erreur explicite, jamais "deja enregistre"', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'ref_conflict' }, error: null });
    const res = await actionManualActivateSubscription(VALID);
    expect(res.success).toBeUndefined();
    expect(res.alreadyApplied).toBeUndefined();
    expect(res.error).toContain('déjà enregistrée pour ce restaurant');
  });

  it('IPv6 : l audit garde l adresse exacte, pas le bloc /64 du limiteur', async () => {
    forwarded.value = '2001:db8:1:2:3:4:5:6';
    rpc.mockResolvedValue({ data: { outcome: 'applied', period_end: 'x' }, error: null });
    await actionManualActivateSubscription(VALID);
    forwarded.value = '203.0.113.7, 10.0.0.1';
    expect(rpc).toHaveBeenCalledWith(
      'manual_activate_subscription',
      expect.objectContaining({ p_ip: '2001:db8:1:2:3:4:5:6' }),
    );
  });

  it('erreur de base : message generique, jamais de succes', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const res = await actionManualActivateSubscription(VALID);
    expect(res).toEqual({ error: 'Activation non enregistrée.' });
  });
});

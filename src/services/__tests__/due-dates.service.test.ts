import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildDueSummaryEmail } from '../email.template-due-dates';
import { buildDueSummary, loadDueDates, sendDueSummary } from '../due-dates.service';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const NOW = new Date('2026-12-29T06:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();
type Row = Record<string, unknown>;

/** Rend les lignes de chaque table et note les filtres poses. */
function fakeAdmin(tables: Record<string, Row[]>, failing?: string) {
  const filters: unknown[][] = [];
  const from = (table: string) => {
    const query: Row = {};
    for (const m of ['select', 'neq', 'is', 'eq', 'order', 'contains']) {
      query[m] = (...args: unknown[]) => {
        if (m !== 'select') filters.push([table, m, ...args]);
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
  return { admin: { from } as unknown as SupabaseClient, filters };
}

const tenant = (id: string, row: Row = {}): Row => ({
  id,
  name: `Resto ${id}`,
  slug: id,
  currency: 'XOF',
  subscription_plan: 'pro',
  subscription_status: 'active',
  billing_interval: 'monthly',
  freeze_reason: null,
  trial_ends_at: null,
  subscription_current_period_end: null,
  stripe_subscription_id: null,
  is_active: true,
  suspended_at: null,
  ...row,
});
const payment = (tenant_id: string, row: Row = {}): Row => ({
  tenant_id,
  operator: 'manual',
  status: 'applied',
  amount: 150000,
  currency: 'XOF',
  payment_method: 'bank_transfer',
  transaction_ref: 'VIR-1',
  months: 6,
  billing_interval: 'monthly',
  decided_at: inDays(-20),
  created_at: inDays(-20),
  ...row,
});

describe('loadDueDates', () => {
  it('rattache a chaque restaurant son dernier paiement et son paiement attendu', async () => {
    const { admin, filters } = fakeAdmin({
      tenants: [
        tenant('paye', { subscription_current_period_end: inDays(20) }),
        tenant('om', { subscription_current_period_end: inDays(4) }),
        tenant('hotel', { subscription_status: 'trial', trial_ends_at: inDays(15) }),
      ],
      subscription_mm_payments: [
        payment('om', {
          operator: 'orange_money',
          status: 'pending',
          payment_method: null,
          months: null,
          transaction_ref: 'OM-2',
        }),
        payment('om', {
          operator: 'orange_money',
          payment_method: null,
          months: null,
          transaction_ref: 'OM-1',
        }),
        payment('paye'),
        payment('paye', { transaction_ref: 'VIEUX', months: 1 }),
      ],
      platform_audit_log: [
        {
          tenant_id: 'hotel',
          metadata: { expected_method: 'check', next: { trial_ends_at: inDays(15) } },
        },
        {
          tenant_id: 'hotel',
          metadata: { expected_method: 'cash', next: { trial_ends_at: inDays(3) } },
        },
      ],
    });
    const dues = new Map((await loadDueDates(admin, NOW)).map((d) => [d.id, d]));

    expect(dues.get('paye')).toMatchObject({
      state: 'to_chase',
      urgency: 'notice',
      paidMonths: 6,
      lastPayment: { reference: 'VIR-1', method: 'bank_transfer', amount: 150000 },
    });
    expect(dues.get('om')).toMatchObject({
      state: 'awaiting_payment',
      expectedMethod: 'orange_money',
      lastPayment: { reference: 'OM-1', method: 'orange_money', months: 1 },
    });
    expect(dues.get('hotel')).toMatchObject({
      state: 'awaiting_payment',
      expectedMethod: 'check',
      lastPayment: null,
    });
    expect(filters).toContainEqual(['tenants', 'is', 'deleted_at', null]);
    expect(filters).toContainEqual(['tenants', 'neq', 'slug', '__platform']);
  });

  it('contact du proprietaire, a defaut le telephone du restaurant', async () => {
    const { admin, filters } = fakeAdmin({
      tenants: [
        tenant('a', { phone: '+22625', owners: [{ email: 'a@example.test', phone: '+22670' }] }),
        tenant('b', { phone: '+22625', owners: [{ email: 'b@example.test', phone: null }] }),
        tenant('c', { phone: null, owners: [] }),
      ],
    });
    const contacts = (await loadDueDates(admin, NOW)).map((d) => d.contact);
    expect(contacts).toEqual([
      { email: 'a@example.test', phone: '+22670' },
      { email: 'b@example.test', phone: '+22625' },
      { email: null, phone: null },
    ]);
    expect(filters).toContainEqual(['tenants', 'contains', 'owners.postes', ['owner']]);
    expect(filters).toContainEqual(['tenants', 'eq', 'owners.is_active', true]);
    expect(filters).toContainEqual(['tenants', 'is', 'owners.deleted_at', null]);
  });

  it('derniere relance : celle de l echeance en cours, jamais une ancienne', async () => {
    const owners = [{ email: 'a@example.test', phone: null }];
    const end = inDays(2);
    const reminded = { reminders_for: end, reminder_d7_at: inDays(-5), reminder_d3_at: inDays(-1) };
    const paid = (id: string, row: Row = {}) =>
      tenant(id, { owners, subscription_current_period_end: end, ...row });
    const { admin } = fakeAdmin({
      tenants: [
        paid('relance'),
        paid('prolonge', { subscription_current_period_end: inDays(40) }),
        paid('sans-adresse', { owners: [] }),
        paid('jamais'),
        tenant('essai', {
          owners,
          subscription_status: 'trial',
          trial_ends_at: inDays(2),
          activation_events: {
            trial_end_j7_sent: inDays(-5),
            trial_end_j3_sent: inDays(-1),
            trial_idle_sent: inDays(0),
          },
        }),
      ],
      subscription_mm_payments: [
        payment('relance', reminded),
        payment('prolonge', reminded),
        payment('sans-adresse', reminded),
        payment('jamais'),
      ],
    });
    const dates = Object.fromEntries(
      (await loadDueDates(admin, NOW)).map((d) => [d.id, d.lastReminderAt]),
    );
    expect(dates).toEqual({
      relance: inDays(-1),
      prolonge: null,
      'sans-adresse': null,
      jamais: null,
      essai: inDays(-1),
    });
  });

  it.each(['tenants', 'subscription_mm_payments', 'platform_audit_log'])(
    'lecture de %s impossible : erreur, jamais une liste fausse',
    async (table) => {
      const { admin } = fakeAdmin({ tenants: [tenant('a')] }, table);
      await expect(loadDueDates(admin, NOW)).rejects.toThrow('Échéances illisibles');
    },
  );
});

describe('resume du matin', () => {
  const send = vi.fn();
  const run = (tenants: Row[], to: string | null = 'equipe@example.test') =>
    sendDueSummary(
      {
        admin: fakeAdmin({ tenants }).admin,
        email: { sendDueSummaryEmail: send },
        to,
        appUrl: 'https://attabl.test',
      },
      NOW,
    );
  const ends = (id: string, n: number, row: Row = {}) =>
    tenant(id, { subscription_current_period_end: inDays(n), ...row });

  beforeEach(() => {
    send.mockReset().mockResolvedValue({ success: true });
  });

  it('dit qui est en retard et qui relancer, avec la date et les jours', async () => {
    expect(await run([ends('a', 5), ends('b', -2), ends('c', 1), ends('loin', 25)])).toBe('sent');
    expect(send).toHaveBeenCalledExactlyOnceWith('equipe@example.test', {
      groups: [
        { title: 'En retard', lines: ['Resto b : 27/12/2026 (depuis 2 jours)'] },
        {
          title: 'À relancer',
          lines: ['Resto c : 30/12/2026 (dans 1 jour)', 'Resto a : 03/01/2027 (dans 5 jours)'],
        },
      ],
      consoleUrl: 'https://attabl.test/admin/platform',
    });
  });

  it('rien a faire : aucun e-mail', async () => {
    expect(
      await run([
        ends('loin', 25),
        ends('vieux', -31),
        ends('suspendu', 2, { suspended_at: inDays(-1) }),
        tenant('inconnu'),
      ]),
    ).toBe('nothing');
    expect(send).not.toHaveBeenCalled();
  });

  it('une echeance inconnue s ajoute quand il y a autre chose a dire', async () => {
    await run([ends('a', 5), tenant('inconnu')]);
    expect(send.mock.calls[0][1].groups.at(-1)).toEqual({
      title: 'Échéance inconnue',
      lines: ['Resto inconnu'],
    });
  });

  it('sans adresse ou envoi refuse : le dit, ne fait pas semblant', async () => {
    expect(await run([ends('a', 5)], null)).toBe('no_address');
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue({ success: false, error: 'boom' });
    expect(await run([ends('a', 5)])).toBe('failed');
  });

  it('un nom de restaurant ne peut pas injecter de HTML', () => {
    const groups = [{ title: 'En retard', lines: ['<img src=x> : 27/12/2026'] }];
    const { subject, html, text } = buildDueSummaryEmail({ groups, consoleUrl: 'https://a.test' });
    expect(subject).toBe('ATTABL - 1 échéance à regarder');
    expect(html).not.toContain('<img src=x>');
    expect(text).toContain('https://a.test');
    expect(buildDueSummary([])).toBeNull();
  });
});

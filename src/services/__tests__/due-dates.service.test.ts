import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildDueSummaryEmail } from '../email.template-due-dates';
import { logger } from '@/lib/logger';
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
    for (const m of ['select', 'neq', 'is', 'eq', 'order', 'contains', 'abortSignal']) {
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

beforeEach(() => vi.mocked(logger.error).mockClear());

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
    // Sans eux : un geste rate compterait, et "le plus recent" serait au hasard.
    expect(filters).toContainEqual(['platform_audit_log', 'eq', 'action', 'keep_open_tenant']);
    expect(filters).toContainEqual([
      'subscription_mm_payments',
      'order',
      'created_at',
      { ascending: false },
    ]);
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
        tenant('essai-prolonge', {
          owners,
          subscription_status: 'trial',
          trial_ends_at: inDays(14),
          activation_events: { trial_end_j3_sent: inDays(-1) },
        }),
      ],
      subscription_mm_payments: [
        payment('relance'),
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
      'essai-prolonge': null,
    });
  });

  it('garde ouvert : une tentative ratee, plus recente, n efface pas l attente en cours', async () => {
    const opening = (n: number, expected_method: string) => ({
      tenant_id: 'hotel',
      metadata: { expected_method, next: { trial_ends_at: inDays(n) } },
    });
    const { admin } = fakeAdmin({
      tenants: [tenant('hotel', { subscription_status: 'trial', trial_ends_at: inDays(15) })],
      platform_audit_log: [opening(30, 'cash'), opening(15, 'check')],
    });
    expect((await loadDueDates(admin, NOW))[0]).toMatchObject({
      state: 'awaiting_payment',
      expectedMethod: 'check',
    });
  });

  it('un paiement a verifier attend une decision, comme un paiement declare', async () => {
    const { admin } = fakeAdmin({
      tenants: [tenant('om', { subscription_current_period_end: inDays(-1) })],
      subscription_mm_payments: [payment('om', { status: 'needs_review' }), payment('om')],
    });
    expect((await loadDueDates(admin, NOW))[0]).toMatchObject({
      state: 'awaiting_payment',
      action: 'confirm_payment',
    });
  });

  it('1000 lignes lues : la liste est peut-etre coupee, le journal le dit', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => tenant(`r${i}`));
    await loadDueDates(fakeAdmin({ tenants: rows(999) }).admin, NOW);
    expect(logger.error).not.toHaveBeenCalled();
    await loadDueDates(fakeAdmin({ tenants: rows(1000) }).admin, NOW);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('1000 lignes'));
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
  const run = (
    tenants: Row[],
    to: string | null = 'equipe@example.test',
    tables: Record<string, Row[]> = {},
  ) =>
    sendDueSummary(
      {
        admin: fakeAdmin({ tenants, ...tables }).admin,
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

  it.each([
    // [fin de periode, ligne attendue ce matin a 06:00 UTC]
    ['2026-12-29T15:00:00Z', "29/12/2026 (aujourd'hui)"],
    ['2026-12-30T15:00:00Z', '30/12/2026 (dans 1 jour)'],
    ['2026-12-28T10:00:00Z', '28/12/2026 (depuis 1 jour)'],
    ['2026-12-27T10:00:00Z', '27/12/2026 (depuis 2 jours)'],
  ])('fin %s : les jours suivent la date affichee', async (end, line) => {
    await run([tenant('a', { subscription_current_period_end: end })]);
    expect(send.mock.calls[0][1].groups[0].lines).toEqual([`Resto a : ${line}`]);
  });

  it('un essai se distingue d une dette', async () => {
    const trial = (id: string, n: number) =>
      tenant(id, { subscription_status: 'trial', trial_ends_at: inDays(n) });
    await run([trial('fini', -3), trial('bientot', 5)]);
    expect(send.mock.calls[0][1].groups.flatMap((g: { lines: string[] }) => g.lines)).toEqual([
      'Resto fini : 26/12/2026 (depuis 3 jours, essai terminé)',
      'Resto bientot : 03/01/2027 (dans 5 jours, essai)',
    ]);
  });

  it('paiement attendu : la derniere semaine, ou tout de suite si le restaurant est ferme', async () => {
    const wait = (id: string, n: number) => ({
      tenant_id: id,
      metadata: { expected_method: 'check', next: { trial_ends_at: inDays(n) } },
    });
    const trial = (id: string, n: number) =>
      tenant(id, { subscription_status: 'trial', trial_ends_at: inDays(n) });
    const pending = { status: 'pending' };
    await run(
      [
        trial('proche', 5),
        trial('loin', 20),
        ends('rembourse', 20, { subscription_status: 'frozen', freeze_reason: 'refund' }),
        tenant('resilie', { subscription_status: 'cancelled' }),
      ],
      'equipe@example.test',
      {
        platform_audit_log: [wait('proche', 5), wait('loin', 20)],
        subscription_mm_payments: [payment('rembourse', pending), payment('resilie', pending)],
      },
    );
    expect(send.mock.calls[0][1].groups).toEqual([
      {
        title: 'Paiement attendu',
        lines: [
          'Resto proche : 03/01/2027 (dans 5 jours, essai)',
          'Resto rembourse : fermé, paiement à confirmer',
          'Resto resilie : fermé, paiement à confirmer',
        ],
      },
    ]);
  });

  it('retard sans date : la cause est dite, sans e-mail a lui seul', async () => {
    const card = { stripe_subscription_id: 'sub_1' };
    const undated = [
      ends('litige', -240, { ...card, subscription_status: 'frozen', freeze_reason: 'dispute' }),
      ends('refuse', 20, { ...card, subscription_status: 'past_due' }),
      ends('gel', 20, { subscription_status: 'frozen' }),
    ];
    expect(await run(undated)).toBe('nothing');
    await run([...undated, ends('b', -2)]);
    expect(send.mock.calls[0][1].groups).toEqual([
      {
        title: 'En retard',
        lines: [
          'Resto b : 27/12/2026 (depuis 2 jours)',
          'Resto gel : gelé, cause inconnue',
          'Resto litige : litige de paiement',
          'Resto refuse : paiement par carte refusé',
        ],
      },
    ]);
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
    expect(buildDueSummary([], NOW)).toBeNull();
  });
});

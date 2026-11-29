import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ServicePush } from '@/services/push.service';

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { sendGroup, recipientsAlreadySent, loadStockFacts, loadCoachFacts, coachWindow } =
  vi.hoisted(() => ({
    coachWindow: { current: null as { ymd: string } | null },
    sendGroup: vi.fn(),
    recipientsAlreadySent: vi.fn(),
    loadStockFacts: vi.fn(),
    loadCoachFacts: vi.fn(),
  }));

vi.mock('../reminder-delivery', () => ({
  createReminderDelivery: () => ({ sendGroup, recipientsAlreadySent }),
}));
vi.mock('../reminder-facts', () => ({ loadStockFacts, loadCoachFacts }));
// Fenetres a heure fixe forcees: le rappel "avant le service" est du, pas le bilan.
vi.mock('../rules', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../rules')>();
  return {
    ...actual,
    preServiceWindow: () => ({ ymd: '2026-11-24', openAt: '11:00' }),
    weeklyCoachWindow: () => coachWindow.current,
  };
});

import { createReminderService } from '../reminder.service';

type Row = Record<string, unknown>;

/**
 * Fausse base: rend les lignes de chaque table, applique le filtre
 * `.in('tenant_id', lot)` et retient la taille de chaque liste passee a `.in`.
 */
function fakeDb(tables: Record<string, Row[]>) {
  const inSizes: { table: string; column: string; size: number }[] = [];
  const client = {
    from(table: string) {
      let rows = tables[table] ?? [];
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'neq', 'not', 'lt', 'gte', 'order']) {
        chain[m] = () => chain;
      }
      chain.in = (column: string, values: unknown[]) => {
        inSizes.push({ table, column, size: values.length });
        if (column === 'tenant_id') rows = rows.filter((r) => values.includes(r.tenant_id));
        return chain;
      };
      chain.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(ok);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, inSizes };
}

const push = {} as ServicePush;
const NOW = new Date('2026-11-24T08:00:00Z');

function tenantRow(i: number): Row {
  return {
    id: `t${i}`,
    slug: `resto-${i}`,
    country: 'BF',
    opening_hours: null,
    default_locale: 'fr',
  };
}

describe('createReminderService.tick, rappels a heure fixe', () => {
  beforeEach(() => {
    sendGroup.mockReset().mockResolvedValue(true);
    recipientsAlreadySent.mockReset().mockResolvedValue(new Set());
    loadStockFacts
      .mockReset()
      .mockResolvedValue({ outOfStock: ['Riz'], low: [], hiddenDishes: [] });
    loadCoachFacts.mockReset();
    coachWindow.current = null;
  });

  it('B86: reprend destinataire par destinataire (celui dont la livraison a echoue est rappele)', async () => {
    const { client } = fakeDb({
      tenants: [tenantRow(1)],
      admin_users: [
        { id: 'owner1', user_id: 'u1', tenant_id: 't1', postes: ['owner'] },
        { id: 'mgr2', user_id: 'u2', tenant_id: 't1', postes: ['manager'] },
      ],
    });
    // Au passage precedent, seule la cloche du proprietaire est partie.
    recipientsAlreadySent.mockResolvedValue(new Set(['owner1']));

    await createReminderService(client, { push }).tick(NOW);

    const recipients = sendGroup.mock.calls.map(([g]) => g.recipient.id);
    expect(recipients).toEqual(['mgr2']);
    expect(sendGroup.mock.calls[0][0]).toMatchObject({
      rule: 'pre_service_stock',
      subjects: [{ key: '2026-11-24' }],
    });
  });

  it('B86 temoin: tous deja servis, rien ne repart et les faits ne sont pas relus', async () => {
    const { client } = fakeDb({
      tenants: [tenantRow(1)],
      admin_users: [{ id: 'owner1', user_id: 'u1', tenant_id: 't1', postes: ['owner'] }],
    });
    recipientsAlreadySent.mockResolvedValue(new Set(['owner1']));

    await createReminderService(client, { push }).tick(NOW);

    expect(sendGroup).not.toHaveBeenCalled();
    expect(loadStockFacts).not.toHaveBeenCalled();
  });

  it('B88: au-dela de 200 restaurants, les listes sont decoupees et le 300e est servi', async () => {
    const tenants = Array.from({ length: 450 }, (_, i) => tenantRow(i));
    const { client, inSizes } = fakeDb({
      tenants,
      admin_users: [{ id: 'owner300', user_id: 'u300', tenant_id: 't300', postes: ['owner'] }],
    });

    await createReminderService(client, { push }).tick(NOW);

    const tenantLists = inSizes.filter((c) => c.column === 'tenant_id');
    expect(tenantLists.length).toBeGreaterThan(0);
    expect(Math.max(...tenantLists.map((c) => c.size))).toBeLessThanOrEqual(200);
    expect(sendGroup.mock.calls.map(([g]) => g.recipient.id)).toEqual(['owner300']);
  });

  it('le coach hebdomadaire va au proprietaire ET au gerant, jamais au chef ni au serveur', async () => {
    coachWindow.current = { ymd: '2026-11-23' };
    loadCoachFacts.mockResolvedValue({
      weeks: 4,
      ordersInWindow: 100,
      peak: { day: 6, hour: 13, avgOrders: 25 },
      dropped: [],
    });
    const { client } = fakeDb({
      tenants: [tenantRow(1)],
      admin_users: [
        { id: 'owner1', user_id: 'u1', tenant_id: 't1', postes: ['owner'] },
        { id: 'mgr1', user_id: 'u2', tenant_id: 't1', postes: ['manager'] },
        { id: 'chef1', user_id: 'u3', tenant_id: 't1', postes: ['chef'] },
        { id: 'waiter1', user_id: 'u4', tenant_id: 't1', postes: ['waiter'] },
      ],
    });

    await createReminderService(client, { push }).tick(NOW);

    const coach = sendGroup.mock.calls
      .map(([g]) => g)
      .filter((g) => g.rule === 'weekly_coach')
      .map((g) => g.recipient.id)
      .sort();
    expect(coach).toEqual(['mgr1', 'owner1']);
  });

  // Audit regression M5: le DROIT `reports.money` decide, pas le nom du poste.
  it('le coach suit le droit reports.money: reglage par personne et reglage du poste', async () => {
    coachWindow.current = { ymd: '2026-11-23' };
    loadCoachFacts.mockResolvedValue({
      weeks: 4,
      ordersInWindow: 100,
      peak: { day: 6, hour: 13, avgOrders: 25 },
      dropped: [],
    });
    const staff = [
      { id: 'owner1', user_id: 'u1', tenant_id: 't1', postes: ['owner'] },
      // Gerant a qui le proprietaire a retire le chiffre: ne le recoit plus.
      {
        id: 'mgrSans',
        user_id: 'u2',
        tenant_id: 't1',
        postes: ['manager'],
        permission_overrides: { 'reports.money': false },
      },
      // Temoin: un gerant sans reglage le recoit.
      { id: 'mgrAvec', user_id: 'u3', tenant_id: 't1', postes: ['manager'] },
      // Caissier a qui le proprietaire l'a donne: le recoit.
      {
        id: 'caisseAvec',
        user_id: 'u4',
        tenant_id: 't1',
        postes: ['cashier'],
        permission_overrides: { 'reports.money': true },
      },
      { id: 'caisseSans', user_id: 'u5', tenant_id: 't1', postes: ['cashier'] },
    ];
    const recipients = async (postePermissions: Row[]) => {
      sendGroup.mockClear();
      const { client } = fakeDb({
        tenants: [tenantRow(1)],
        admin_users: staff,
        poste_permissions: postePermissions,
      });
      await createReminderService(client, { push }).tick(NOW);
      return sendGroup.mock.calls
        .map(([g]) => g)
        .filter((g) => g.rule === 'weekly_coach')
        .map((g) => g.recipient.id)
        .sort();
    };

    expect(await recipients([])).toEqual(['caisseAvec', 'mgrAvec', 'owner1']);
    // Le restaurant retire le chiffre au poste Gerant: seul le reglage par
    // personne et le proprietaire restent.
    expect(
      await recipients([
        { tenant_id: 't1', poste: 'manager', permissions: { 'reports.money': false } },
      ]),
    ).toEqual(['caisseAvec', 'owner1']);
  });

  it('temoin: sans fenetre du bilan, personne ne recoit le coach', async () => {
    coachWindow.current = null;
    const { client } = fakeDb({
      tenants: [tenantRow(1)],
      admin_users: [{ id: 'owner1', user_id: 'u1', tenant_id: 't1', postes: ['owner'] }],
    });

    await createReminderService(client, { push }).tick(NOW);

    expect(sendGroup.mock.calls.filter(([g]) => g.rule === 'weekly_coach')).toEqual([]);
  });
});

describe('createReminderService.tick, resolution des rappels de service', () => {
  /** Fausse base dediee: lignes de rappels ouverts, commandes filtrees par `.in(colonne, lot)`. */
  function dbRappels(reminders: Row[], orders: Row[]) {
    const lookups: string[] = [];
    const resolved: string[] = [];
    const client = {
      from(table: string) {
        let rows: Row[] = table === 'tenants' ? [tenantRow(1)] : [];
        if (table === 'reminders') rows = reminders;
        if (table === 'orders') rows = orders;
        let stale = false;
        let orderLookup = false;
        const chain: Record<string, unknown> = {};
        for (const m of ['select', 'eq', 'is', 'neq', 'not', 'gte', 'order'])
          chain[m] = () => chain;
        chain.lt = () => ((stale = true), chain);
        chain.update = () => ({
          in: async (_c: string, ids: string[]) => (resolved.push(...ids), { error: null }),
        });
        chain.in = (column: string, values: unknown[]) => {
          if (table === 'orders') {
            lookups.push(column);
            if (column === 'kitchen_id') {
              orderLookup = true;
              rows = rows.filter((r) => values.includes(r.kitchen_id));
            }
          }
          return chain;
        };
        chain.then = (ok: (v: unknown) => unknown) =>
          Promise.resolve({
            // Les chargements de faits (colonne tenant_id) et le menage "trop vieux" ne rendent rien.
            data: (table === 'orders' && !orderLookup) || stale ? [] : rows,
            error: null,
          }).then(ok);
        return chain;
      },
    } as unknown as SupabaseClient;
    return { client, lookups, resolved };
  }

  const ouvert = (subject_key: string, rule = 'order_not_started'): Row => ({
    id: 'r1',
    rule,
    subject_key,
    notification_id: null,
  });

  beforeEach(() => {
    sendGroup.mockReset().mockResolvedValue(true);
    recipientsAlreadySent.mockReset().mockResolvedValue(new Set());
    loadStockFacts.mockReset().mockResolvedValue({ outOfStock: [], low: [], hiddenDishes: [] });
    loadCoachFacts.mockReset();
    coachWindow.current = null;
  });

  it('retrouve la commande par kitchen_id: servie, le rappel est regle', async () => {
    const { client, lookups, resolved } = dbRappels(
      [ouvert('k1')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'served', ready_at: null }],
    );
    const report = await createReminderService(client, { push }).tick(NOW);

    expect(report.resolved).toBe(1);
    expect(resolved).toEqual(['r1']);
    expect(lookups).toContain('kitchen_id');
    expect(lookups).not.toContain('id');
  });

  it('temoin: la commande est toujours en attente, le rappel reste ouvert', async () => {
    const { client, resolved } = dbRappels(
      [ouvert('k1')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'pending', ready_at: null }],
    );
    const report = await createReminderService(client, { push }).tick(NOW);

    expect(report.resolved).toBe(0);
    expect(resolved).toEqual([]);
  });

  it('reprend d abord les cles de l ancien code (sur orders.id), sur la fenetre des rappels ouverts', async () => {
    const calls: string[] = [];
    const base = dbRappels(
      [ouvert('k1')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'pending', ready_at: null }],
    );
    const rpc = vi.fn(async () => (calls.push('reprise'), { data: 0, error: null }));
    const from = (table: string) => {
      if (table === 'reminders') calls.push('lecture des rappels');
      return (base.client as unknown as { from: (t: string) => unknown }).from(table);
    };
    const client = { from, rpc } as unknown as SupabaseClient;
    const report = await createReminderService(client, { push }).tick(NOW);

    // 6 heures : la meme fenetre que celle des rappels consideres ouverts.
    expect(rpc).toHaveBeenCalledWith('reprendre_cles_rappels', {
      p_depuis: '2026-11-24T02:00:00.000Z',
    });
    expect(calls[0]).toBe('reprise');
    expect(calls).toContain('lecture des rappels');
    // Le rappel ouvert est retrouve : ni solde ni recree (aucune alerte en double).
    expect(report.resolved).toBe(0);
    expect(base.resolved).toEqual([]);
  });

  it('une reprise en panne n empeche ni le menage ni les nouveaux rappels', async () => {
    const base = dbRappels(
      [ouvert('k1')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'served', ready_at: null }],
    );
    const client = {
      from: (base.client as unknown as { from: unknown }).from,
      rpc: vi.fn(async () => ({ data: null, error: { message: 'panne' } })),
    } as unknown as SupabaseClient;
    const report = await createReminderService(client, { push }).tick(NOW);
    expect(report.resolved).toBe(1);
  });

  it('une cle restee sur orders.id (reprise en panne) ne trouve rien: elle est reglee, meme commande en attente', async () => {
    const { client, resolved } = dbRappels(
      [ouvert('order-secret-1')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'pending', ready_at: null }],
    );
    const report = await createReminderService(client, { push }).tick(NOW);

    expect(report.resolved).toBe(1);
    expect(resolved).toEqual(['r1']);
  });

  it('prete: la cle kitchen_id@ready_at reste ouverte tant que ready_at est inchange, sinon reglee', async () => {
    const pret = '2026-11-24T07:50:00.000Z';
    const garde = dbRappels(
      [ouvert(`k1@${pret}`, 'order_ready_not_served')],
      [{ id: 'order-secret-1', kitchen_id: 'k1', status: 'ready', ready_at: pret }],
    );
    expect((await createReminderService(garde.client, { push }).tick(NOW)).resolved).toBe(0);

    const renvoyee = dbRappels(
      [ouvert(`k1@${pret}`, 'order_ready_not_served')],
      [
        {
          id: 'order-secret-1',
          kitchen_id: 'k1',
          status: 'ready',
          ready_at: '2026-11-24T07:55:00.000Z',
        },
      ],
    );
    expect((await createReminderService(renvoyee.client, { push }).tick(NOW)).resolved).toBe(1);
  });
});

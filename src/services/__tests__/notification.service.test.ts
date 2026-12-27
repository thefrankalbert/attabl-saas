import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  checkAndNotifyLowStock,
  notifyDestockRecovered,
  sendDailyStockDigests,
} from '../notification.service';

const mockFrom = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: mockFrom }) }));

const mockSendStockAlertEmail = vi.fn();
vi.mock('@/services/email.service', () => ({
  sendStockAlertEmail: (...args: unknown[]) => mockSendStockAlertEmail(...args),
}));
const mockPush = vi.fn();
vi.mock('@/services/push.service', () => ({
  createPushService: () => ({ envoyerAuxAppareilsDuTenant: mockPush }),
}));

type Row = Record<string, unknown>;
type Db = Record<string, Row[]>;

/** Petite base en memoire : les filtres s'appliquent vraiment, l'etat dure. */
function useDb(db: Db, failing: string[] = []) {
  let nextId = 0;
  mockFrom.mockImplementation((table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let max = Infinity;
    let deleting = false;
    const same = (a: unknown, b: unknown) =>
      Array.isArray(a) ? `{${a.join(',')}}` === b : (a ?? null) === b;
    const where = (f: (r: Row) => boolean) => (filters.push(f), query);
    const run = () => {
      if (failing.includes(table)) return { data: null, error: { message: 'boom' } };
      const hit = (db[table] ??= []).filter((r) => filters.every((f) => f(r)));
      if (deleting) db[table] = db[table].filter((r) => !hit.includes(r));
      return { data: hit.slice(0, max), error: null };
    };
    const one = async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    };
    const query = {
      select: () => query,
      delete: () => ((deleting = true), query),
      insert: async (rows: Row | Row[]) => {
        if (failing.includes(table)) return { error: { message: 'boom' } };
        const added = [rows].flat().map((r) => ({
          id: `n${nextId++}`,
          sent_at: new Date().toISOString(),
          ...r,
        }));
        (db[table] ??= []).push(...added);
        return { error: null };
      },
      eq: (c: string, v: unknown) => where((r) => same(r[c], v)),
      neq: (c: string, v: unknown) => where((r) => !same(r[c], v)),
      is: (c: string, v: unknown) => where((r) => same(r[c], v)),
      not: (c: string, _op: string, v: unknown) => where((r) => !same(r[c], v)),
      in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
      gte: (c: string, v: string) => where((r) => String(r[c]) >= v),
      order: (c: string) => {
        db[table]?.sort((a, b) => String(b[c]).localeCompare(String(a[c])));
        return query;
      },
      limit: (n: number) => ((max = n), query),
      single: one,
      maybeSingle: one,
      then: (ok: (v: unknown) => unknown) => ok(run()),
    };
    return query;
  });
}

const member = (email: string, postes: string[], extra: Row = {}): Row => ({
  tenant_id: 't1',
  email,
  postes,
  permission_overrides: null,
  is_active: true,
  deleted_at: null,
  ...extra,
});
const ingredient = (id: string, stock: number, min: number, tenant = 't1'): Row => ({
  id,
  tenant_id: tenant,
  name: id,
  unit: 'kg',
  current_stock: stock,
  min_stock_alert: min,
  is_active: true,
});
const base = (): Db => ({
  tenants: [{ id: 't1', name: 'Chez Awa', slug: 'awa', is_active: true }],
  admin_users: [member('patron@awa.test', ['owner'])],
  ingredients: [ingredient('riz', 2, 5)],
});

const HOUR = 3_600_000;
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const digest = () => sendDailyStockDigests(new Date());

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-12-28T18:00:00Z');
  mockSendStockAlertEmail.mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

describe('checkAndNotifyLowStock', () => {
  it('previent au passage du seuil, sans e-mail, puis se tait douze heures', async () => {
    const db = base();
    useDb(db);
    for (let h = 0; h <= 12; h++) {
      await checkAndNotifyLowStock('t1');
      vi.setSystemTime(Date.now() + HOUR);
    }
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]).toMatchObject({ tenant_id: 't1', type: 'stock_alert' });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
  });

  it('la rupture previent de nouveau, une fois', async () => {
    const db = base();
    useDb(db);
    await checkAndNotifyLowStock('t1');
    db.ingredients[0].current_stock = -0.9;
    await checkAndNotifyLowStock('t1');
    await checkAndNotifyLowStock('t1');
    expect(db.notifications.map((n) => n.title)).toEqual([
      'Alerte stock: riz',
      'Rupture de stock: riz',
    ]);
  });

  it('une seconde vente pendant l envoi du push ne previent pas deux fois', async () => {
    const db = base();
    useDb(db);
    mockPush.mockImplementationOnce(() => checkAndNotifyLowStock('t1'));
    await checkAndNotifyLowStock('t1');
    expect(db.notifications).toHaveLength(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('un petit ajout qui reste sous le seuil ne previent pas', async () => {
    const db = base();
    db.ingredients[0].current_stock = 0;
    useDb(db);
    await checkAndNotifyLowStock('t1');
    db.ingredients[0].current_stock = 1;
    await checkAndNotifyLowStock('t1');
    expect(db.notifications).toHaveLength(1);
  });

  it('remonte puis repasse sous le seuil : nouvelle alerte', async () => {
    const db = base();
    useDb(db);
    await checkAndNotifyLowStock('t1');
    db.ingredients[0].current_stock = 20;
    await checkAndNotifyLowStock('t1', 'riz');
    expect(db.stock_alert_notifications).toHaveLength(0);
    db.ingredients[0].current_stock = 3;
    await checkAndNotifyLowStock('t1');
    expect(db.notifications).toHaveLength(2);
  });

  it('ne regarde que le produit touche, et que ce restaurant', async () => {
    const db = base();
    db.ingredients.push(ingredient('sel', 0, 1), ingredient('ble', 0, 1, 't2'));
    useDb(db);
    await checkAndNotifyLowStock('t1', 'sel');
    expect(db.notifications.map((n) => n.title)).toEqual(['Rupture de stock: sel']);
    await checkAndNotifyLowStock('t1');
    expect(db.notifications.map((n) => n.title)).toEqual([
      'Rupture de stock: sel',
      'Alerte stock: riz',
    ]);
  });

  it.each(['ingredients', 'stock_alert_notifications', 'tenants'])(
    'lecture de %s en echec : rien ne part',
    async (table) => {
      const db = base();
      useDb(db, [table]);
      await checkAndNotifyLowStock('t1');
      expect(db.notifications ?? []).toHaveLength(0);
      expect(mockPush).not.toHaveBeenCalled();
    },
  );
});

describe('sendDailyStockDigests', () => {
  const recipients = () => mockSendStockAlertEmail.mock.calls[0]?.[0];

  it('stock bas douze heures : un seul e-mail, et aucun le lendemain sans nouveaute', async () => {
    const db = base();
    useDb(db);
    for (let h = 0; h < 12; h++) {
      await checkAndNotifyLowStock('t1');
      vi.setSystemTime(Date.now() + HOUR);
    }
    expect(await digest()).toEqual({ sent: 1, failed: 0 });
    // Tache relancee le meme jour, puis les deux matins suivants.
    expect(await digest()).toEqual({ sent: 0, failed: 0 });
    vi.setSystemTime(Date.now() + 24 * HOUR);
    await digest();
    vi.setSystemTime(Date.now() + 24 * HOUR);
    await digest();
    expect(mockSendStockAlertEmail).toHaveBeenCalledTimes(1);
  });

  it('un autre produit passe sous le seuil : nouveau resume, avec tout ce qui est bas', async () => {
    const db = base();
    useDb(db);
    await checkAndNotifyLowStock('t1');
    await digest();
    vi.setSystemTime(Date.now() + 23 * HOUR);
    db.ingredients.push(ingredient('sel', 0, 1), ingredient('eau', 9, 1));
    await checkAndNotifyLowStock('t1');
    vi.setSystemTime(Date.now() + HOUR);
    await digest();
    expect(mockSendStockAlertEmail).toHaveBeenCalledTimes(2);
    const { items } = mockSendStockAlertEmail.mock.calls[1][1] as { items: { name: string }[] };
    expect(items.map((i) => i.name)).toEqual(['riz', 'sel']);
  });

  it('ecrit a qui gere le stock ; ni au serveur, ni au caissier, ni aux partis', async () => {
    const db = base();
    db.admin_users.push(
      member('gerant@awa.test', ['manager']),
      member('serveur@awa.test', ['server']),
      member('caissier@awa.test', ['cashier']),
      member('chef@awa.test', ['chef']),
      member('cuisinier@awa.test', ['cook']),
      member('aide@awa.test', ['server'], { permission_overrides: { 'inventory.edit': true } }),
      member('retire@awa.test', ['manager'], { permission_overrides: { 'inventory.edit': false } }),
      member('banni@awa.test', ['manager'], { is_active: false }),
      member('parti@awa.test', ['manager'], { deleted_at: '2026-12-01' }),
      member('ailleurs@b.test', ['owner'], { tenant_id: 't2' }),
      member('patron@awa.test', ['manager']),
    );
    useDb(db);
    await checkAndNotifyLowStock('t1');
    await digest();
    expect(recipients()).toEqual([
      'patron@awa.test',
      'gerant@awa.test',
      'chef@awa.test',
      'aide@awa.test',
    ]);
  });

  it('le reglage du restaurant pour un poste compte', async () => {
    const db = base();
    db.admin_users.push(
      member('commis@awa.test', ['cook']),
      member('gerant@awa.test', ['manager']),
    );
    db.poste_permissions = [
      { tenant_id: 't1', poste: 'cook', permissions: { 'inventory.edit': true } },
      { tenant_id: 't1', poste: 'manager', permissions: { 'inventory.edit': false } },
    ];
    useDb(db);
    await checkAndNotifyLowStock('t1');
    await digest();
    expect(recipients()).toEqual(['patron@awa.test', 'commis@awa.test']);
  });

  it('reglages illisibles : seul le proprietaire recoit', async () => {
    const db = base();
    db.admin_users.push(member('gerant@awa.test', ['manager']));
    useDb(db, ['poste_permissions']);
    await checkAndNotifyLowStock('t1');
    await digest();
    expect(recipients()).toEqual(['patron@awa.test']);
  });

  it('produit remonte avant le matin, ou restaurant ferme : aucun e-mail', async () => {
    const db = base();
    useDb(db);
    await checkAndNotifyLowStock('t1');
    db.ingredients[0].current_stock = 20;
    await digest();
    db.ingredients[0].current_stock = 1;
    db.tenants[0].is_active = false;
    await digest();
    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
  });

  it('aucune adresse joignable : ni envoye, ni en echec', async () => {
    useDb(base());
    await checkAndNotifyLowStock('t1');
    mockSendStockAlertEmail.mockResolvedValueOnce(false);
    expect(await digest()).toEqual({ sent: 0, failed: 0 });
  });

  it('e-mail en echec : le resume part le lendemain', async () => {
    const db = base();
    useDb(db);
    await checkAndNotifyLowStock('t1');
    mockSendStockAlertEmail.mockRejectedValueOnce(new Error('refus'));
    expect(await digest()).toEqual({ sent: 0, failed: 1 });
    vi.setSystemTime(Date.now() + 24 * HOUR);
    expect(await digest()).toEqual({ sent: 1, failed: 0 });
  });

  it('un restaurant en echec n arrete pas les autres', async () => {
    const db = base();
    db.tenants.push({ id: 't2', name: 'B', slug: 'b', is_active: true });
    db.admin_users.push(member('b@b.test', ['owner'], { tenant_id: 't2' }));
    db.ingredients.push(ingredient('ble', 0, 1, 't2'));
    useDb(db);
    await checkAndNotifyLowStock('t1');
    await checkAndNotifyLowStock('t2');
    mockSendStockAlertEmail.mockRejectedValueOnce(new Error('boom'));
    expect(await digest()).toEqual({ sent: 1, failed: 1 });
  });
});

describe('notifyDestockFailed', () => {
  /**
   * The dish goes out whether or not the deduction worked. If nobody is told,
   * the gap is only found at the next physical count - with no way to know which
   * order caused it. And in a rush with one ingredient at zero EVERY order fails,
   * so the warning has to be told once, not fifty times.
   */
  const insertSpy = vi.fn().mockResolvedValue({ error: null });

  function wire(opts: { orderNumber?: string | null; recent?: unknown[] }) {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi
            .fn()
            .mockResolvedValue({ data: { order_number: opts.orderNumber ?? 'CMD-7' } }),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        like: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue({ data: opts.recent ?? [], error: null }),
        insert: insertSpy,
      };
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    insertSpy.mockClear();
  });

  it('warns the restaurant, naming the order and pointing at the history', async () => {
    const { notifyDestockFailed } = await import('../notification.service');
    wire({ orderNumber: 'CMD-7' });

    await notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-1' });

    expect(insertSpy).toHaveBeenCalledTimes(1);
    const row = insertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(row.tenant_id).toBe('tenant-1');
    expect(row.title).toContain('CMD-7');
    // No more "shortage" wording (audit B146): destock_order no longer
    // refuses a short ingredient, so a failure is never a shortage.
    expect(row.body).toContain('Vérifiez le stock à la main');
    expect(row.body).not.toContain('insuffisant');
    expect(row.link).toBe('/inventory');
  });

  it('case 26 (D4): a failed restock says so, in its own words', async () => {
    const { notifyDestockFailed } = await import('../notification.service');
    wire({ orderNumber: 'CMD-8' });

    await notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-2', kind: 'restock' });

    const row = insertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(row.title).toBe('Stock non remis - commande CMD-8');
    expect(row.body).toContain("n'ont pas été remis en stock");
    expect(row.link).toBe('/inventory');
  });

  it('stays silent when the same warning was already raised recently', async () => {
    const { notifyDestockFailed } = await import('../notification.service');
    wire({ recent: [{ id: 'notif-existing' }] });

    await notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-3' });

    expect(insertSpy).not.toHaveBeenCalled();
  });

  it('re-arms once a member has acknowledged the latest warning (read per person)', async () => {
    // Members no longer flip the shared flag of a restaurant-wide row: the
    // acknowledgement is a notification_reads row. A second, unrelated failure
    // within 15 minutes must still be told.
    const { notifyDestockFailed } = await import('../notification.service');
    wire({
      recent: [{ id: 'notif-acked', read: false, notification_reads: [{ user_id: 'u-1' }] }],
    });

    await notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-5' });

    expect(insertSpy).toHaveBeenCalledTimes(1);
  });

  it('re-arms on a legacy row acknowledged through the shared flag', async () => {
    const { notifyDestockFailed } = await import('../notification.service');
    wire({ recent: [{ id: 'notif-legacy', read: true, notification_reads: [] }] });

    await notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-6' });

    expect(insertSpy).toHaveBeenCalledTimes(1);
  });

  it('never throws, even when the database is unreachable', async () => {
    const { notifyDestockFailed } = await import('../notification.service');
    mockFrom.mockImplementation(() => {
      throw new Error('connection refused');
    });

    await expect(
      notifyDestockFailed({ tenantId: 'tenant-1', orderId: 'order-4' }),
    ).resolves.toBeUndefined();
  });
});

describe('notifyDestockRecovered', () => {
  it('une notification au bon restaurant, qui dit de ne pas corriger a la main', async () => {
    const db: Db = {};
    useDb(db);
    await notifyDestockRecovered('t1', 3);
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]).toMatchObject({
      tenant_id: 't1',
      type: 'stock_alert',
      body: "3 ventes n'avaient pas été déduites, c'est fait cette nuit : ne corrigez pas à la main.",
    });
  });
});

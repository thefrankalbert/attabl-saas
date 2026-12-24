import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkAndNotifyLowStock } from '../notification.service';

// Mock createAdminClient
const mockFrom = vi.fn();
const mockSupabase = {
  from: mockFrom,
};

// `push.service` (desormais dans ce graphe d imports) declare `server-only`.
vi.mock('server-only', () => ({}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mockSupabase,
}));

// Mock email service
const mockSendStockAlertEmail = vi.fn();
vi.mock('@/services/email.service', () => ({
  sendStockAlertEmail: (...args: unknown[]) => mockSendStockAlertEmail(...args),
}));

function setupChain(data: unknown, error: unknown = null) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data, error }),
    insert: vi.fn().mockResolvedValue({ data: null, error: null }),
    then: undefined, // Resolve as final value
  };
}

// The ingredients query is terminal at .eq('is_active', true) - no .or() / column
// comparison (that was the C1 bug: PostgREST cannot compare current_stock to the
// min_stock_alert column). The builder is awaited directly, so it must be thenable.
function ingredientsChain(data: unknown, error: unknown = null) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    then: (resolve: (value: { data: unknown; error: unknown }) => void) => resolve({ data, error }),
  };
  return chain;
}

// B58: une seule lecture des destinataires, terminale sur `.not('email', ...)`.
// Les filtres poses sont gardes pour verifier actif et non supprime.
function adminUsersChain(emails: string[], error: unknown = null) {
  const filters: unknown[][] = [];
  const chain = {
    filters,
    select: vi.fn().mockReturnThis(),
    eq: vi.fn((...a: unknown[]) => {
      filters.push(['eq', ...a]);
      return chain;
    }),
    is: vi.fn((...a: unknown[]) => {
      filters.push(['is', ...a]);
      return chain;
    }),
    not: vi.fn(async () => ({ data: emails.map((email) => ({ email })), error })),
  };
  return chain;
}

describe('checkAndNotifyLowStock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when no low stock ingredients', async () => {
    const chain = ingredientsChain([]);
    mockFrom.mockReturnValue(chain);

    await checkAndNotifyLowStock('tenant-1');
    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
    // Regression guard for C1: must NOT use a column-vs-column .or() filter
    expect(chain.or).not.toHaveBeenCalled();
  });

  it('ne regarde que le produit touche quand il est donne', async () => {
    const chain = ingredientsChain([]);
    mockFrom.mockReturnValue(chain);
    await checkAndNotifyLowStock('tenant-1', 'ing-1');
    expect(chain.eq).toHaveBeenCalledWith('tenant_id', 'tenant-1');
    expect(chain.eq).toHaveBeenCalledWith('id', 'ing-1');
  });

  it('returns early on ingredient fetch error', async () => {
    const chain = ingredientsChain(null, { message: 'DB error' });
    mockFrom.mockReturnValue(chain);

    await checkAndNotifyLowStock('tenant-1');
    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
  });

  it('filters already-notified ingredients (1hr rate limit)', async () => {
    const lowStockItems = [
      { id: 'ing-1', name: 'Salt', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
      { id: 'ing-2', name: 'Pepper', unit: 'kg', current_stock: 2, min_stock_alert: 10 },
    ];

    let callIndex = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain(lowStockItems);
      }
      if (table === 'stock_alert_notifications') {
        if (callIndex === 0) {
          callIndex++;
          // Rate limit: ing-1 was already notified
          const chain = setupChain(null);
          chain.gte.mockResolvedValue({ data: [{ ingredient_id: 'ing-1' }], error: null });
          return chain;
        }
        // Insert call
        return { insert: vi.fn().mockResolvedValue({ data: null, error: null }) };
      }
      if (table === 'admin_users') return adminUsersChain(['admin@test.com']);
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { name: 'Test Restaurant', slug: 'test-restaurant' },
            error: null,
          }),
        };
      }
      return setupChain(null);
    });

    mockSendStockAlertEmail.mockResolvedValue(true);

    await checkAndNotifyLowStock('tenant-1');

    // Only Pepper should be in the email (Salt was rate-limited)
    expect(mockSendStockAlertEmail).toHaveBeenCalledWith(
      ['admin@test.com'],
      expect.objectContaining({
        items: expect.arrayContaining([expect.objectContaining({ name: 'Pepper' })]),
      }),
    );
  });

  it('cas 18 : vente avec stock insuffisant, le stock passe sous zero et l alerte part', async () => {
    // destock_order deduit meme sous zero (C-048, prouve en base par
    // destock-edge-cases.test.ts) ; c est ce controle qui previent le restaurant.
    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain([
          { id: 'ing-neg', name: 'Farine', unit: 'g', current_stock: -0.9, min_stock_alert: 0 },
          { id: 'ing-ok', name: 'Sel', unit: 'g', current_stock: 5, min_stock_alert: 2 },
        ]);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        return chain;
      }
      if (table === 'admin_users') return adminUsersChain(['admin@test.com']);
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { name: 'Test Restaurant', slug: 'test-restaurant' },
            error: null,
          }),
        };
      }
      return setupChain(null);
    });
    mockSendStockAlertEmail.mockResolvedValue(true);

    await checkAndNotifyLowStock('tenant-1');

    expect(mockSendStockAlertEmail).toHaveBeenCalledTimes(1);
    const items = (mockSendStockAlertEmail.mock.calls[0][1] as { items: { name: string }[] }).items;
    expect(items.map((i) => i.name)).toEqual(['Farine']);
  });

  it('B58: n ecrit qu aux membres actifs et non supprimes, chaque adresse une fois', async () => {
    const admins = adminUsersChain(['a@test.com', 'a@test.com', 'b@test.com']);
    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain([
          { id: 'ing-1', name: 'Riz', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
        ]);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        return chain;
      }
      if (table === 'admin_users') return admins;
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: { name: 'R', slug: 'r' }, error: null }),
        };
      }
      return setupChain(null);
    });
    mockSendStockAlertEmail.mockResolvedValue(true);

    await checkAndNotifyLowStock('tenant-1');

    expect(admins.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'tenant_id', 'tenant-1'],
        ['eq', 'is_active', true],
        ['is', 'deleted_at', null],
      ]),
    );
    expect(mockSendStockAlertEmail).toHaveBeenCalledWith(
      ['a@test.com', 'b@test.com'],
      expect.anything(),
    );
  });

  it('returns early when no admin users exist', async () => {
    const lowStockItems = [
      { id: 'ing-1', name: 'Salt', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
    ];

    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain(lowStockItems);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        return chain;
      }
      if (table === 'admin_users') return adminUsersChain([]);
      return setupChain(null);
    });

    await checkAndNotifyLowStock('tenant-1');
    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
  });

  it('handles email send failure gracefully', async () => {
    const lowStockItems = [
      { id: 'ing-1', name: 'Salt', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
    ];

    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain(lowStockItems);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        return chain;
      }
      if (table === 'admin_users') return adminUsersChain(['admin@test.com']);
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { name: 'Test', slug: 'test' },
            error: null,
          }),
        };
      }
      return setupChain(null);
    });

    mockSendStockAlertEmail.mockResolvedValue(false);

    // Should not throw, just return
    await expect(checkAndNotifyLowStock('tenant-1')).resolves.toBeUndefined();
  });

  it('sends email with correct recipients and items', async () => {
    const lowStockItems = [
      { id: 'ing-1', name: 'Salt', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
    ];

    const insertMock = vi.fn().mockResolvedValue({ data: null, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain(lowStockItems);
      }
      if (table === 'stock_alert_notifications') {
        // First call: rate limit check; Second call: insert
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        chain.insert = insertMock;
        return chain;
      }
      if (table === 'admin_users') return adminUsersChain(['admin1@test.com', 'admin2@test.com']);
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { name: 'Test Restaurant', slug: 'test-restaurant' },
            error: null,
          }),
        };
      }
      return setupChain(null);
    });

    mockSendStockAlertEmail.mockResolvedValue(true);

    await checkAndNotifyLowStock('tenant-1');

    expect(mockSendStockAlertEmail).toHaveBeenCalledWith(
      ['admin1@test.com', 'admin2@test.com'],
      expect.objectContaining({
        tenantName: 'Test Restaurant',
        items: [
          expect.objectContaining({
            name: 'Salt',
            is_out: true,
          }),
        ],
      }),
    );
  });

  it('records notifications after successful email send', async () => {
    const lowStockItems = [
      { id: 'ing-1', name: 'Salt', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
    ];

    const insertMock = vi.fn().mockResolvedValue({ data: null, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain(lowStockItems);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        chain.insert = insertMock;
        return chain;
      }
      if (table === 'admin_users') return adminUsersChain(['admin@test.com']);
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { name: 'Test', slug: 'test' },
            error: null,
          }),
        };
      }
      return setupChain(null);
    });

    mockSendStockAlertEmail.mockResolvedValue(true);

    await checkAndNotifyLowStock('tenant-1');

    expect(insertMock).toHaveBeenCalledWith([
      expect.objectContaining({
        tenant_id: 'tenant-1',
        ingredient_id: 'ing-1',
        alert_type: 'out_of_stock',
        sent_to: ['admin@test.com'],
      }),
    ]);
  });
});

// B57 (revue ligne par ligne, lot B2b-2): si l'e-mail ne partait pas (envoi en
// echec, ou aucun membre avec e-mail), la fonction s'arretait AVANT la
// notification dans l'application et le push, et sans poser la limite d'une
// heure: meme echec, meme silence, a chaque commande.
describe('checkAndNotifyLowStock - alerte sans e-mail (B57)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function harness(emails: Array<{ email: string }>) {
    const notifInsert = vi.fn().mockResolvedValue({ data: null, error: null });
    const rateInsert = vi.fn().mockResolvedValue({ data: null, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'ingredients') {
        return ingredientsChain([
          { id: 'ing-1', name: 'Riz', unit: 'kg', current_stock: 0, min_stock_alert: 5 },
        ]);
      }
      if (table === 'stock_alert_notifications') {
        const chain = setupChain(null);
        chain.gte.mockResolvedValue({ data: [], error: null });
        chain.insert = rateInsert;
        return chain;
      }
      if (table === 'notifications') {
        return { insert: notifInsert };
      }
      if (table === 'admin_users') return adminUsersChain(emails.map((e) => e.email));
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi
            .fn()
            .mockResolvedValue({ data: { name: 'Resto', slug: 'resto' }, error: null }),
        };
      }
      return setupChain(null);
    });
    return { notifInsert, rateInsert };
  }

  it('e-mail en echec: la notification dans l application part, la limite d une heure est posee', async () => {
    const { notifInsert, rateInsert } = harness([{ email: 'patron@resto.test' }]);
    mockSendStockAlertEmail.mockResolvedValue(false);

    await checkAndNotifyLowStock('tenant-1');

    expect(notifInsert).toHaveBeenCalledWith([
      expect.objectContaining({ tenant_id: 'tenant-1', type: 'stock_alert' }),
    ]);
    expect(rateInsert).toHaveBeenCalledWith([
      expect.objectContaining({ ingredient_id: 'ing-1', sent_to: [] }),
    ]);
  });

  it('aucun membre avec e-mail: la notification dans l application part quand meme', async () => {
    const { notifInsert } = harness([]);

    await checkAndNotifyLowStock('tenant-1');

    expect(mockSendStockAlertEmail).not.toHaveBeenCalled();
    expect(notifInsert).toHaveBeenCalledTimes(1);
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

import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Lot 2 des roles: l'ecran cuisine envoie l'identifiant de cuisine
 * (`orders.kitchen_id`) et ecrit par les vues `kitchen_orders` /
 * `kitchen_order_items`. Un membre qui ecrit la table (`orders.take`) garde le
 * chemin d'avant. Ces tests passent par le VRAI service de commande et la VRAIE
 * resolution de cible: seuls les clients Supabase sont simules, et enregistrent
 * chaque ecriture (table, valeurs, filtres).
 */

vi.mock('server-only', () => ({}));
const afterCallbacks: (() => unknown)[] = [];
vi.mock('next/server', async (importActual) => ({
  ...(await importActual<typeof import('next/server')>()),
  after: (cb: () => unknown) => {
    afterCallbacks.push(cb);
  },
}));
async function runScheduled() {
  for (const cb of afterCallbacks.splice(0)) await cb();
}

const mockInfo = vi.fn();
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: (...a: unknown[]) => mockInfo(...a) },
}));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';
const ORDER_ID = '33333333-3333-4333-a333-333333333333';
const KITCHEN_ID = '55555555-5555-4555-a555-555555555555';
const ITEM_ID = '66666666-6666-4666-a666-666666666666';
const SESSION_ID = 'session-1';

interface Write {
  table: string;
  payload: Record<string, unknown>;
  eq: Array<[string, unknown]>;
}
const writes: Write[] = [];
const sessionReleases: string[] = [];

// Client du membre: lectures de statut, ecritures enregistrees.
function authedFrom(table: string) {
  const eq: Array<[string, unknown]> = [];
  let write: Write | null = null;
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.in = () => b;
  b.is = () => b;
  b.eq = (col: string, val: unknown) => {
    eq.push([col, val]);
    return b;
  };
  b.update = (payload: Record<string, unknown>) => {
    write = { table, payload, eq };
    writes.push(write);
    return b;
  };
  b.maybeSingle = async () => ({ data: { id: eq[0]?.[1], status: 'pending' }, error: null });
  b.then = (ok: (v: unknown) => unknown) =>
    ok({ data: write ? [{ id: 'x' }] : [], error: null, count: 1 });
  return b;
}
const authedSupabase = { from: vi.fn(authedFrom) };

// Client de service: resolution de la cible, restaurant, liberation de la table.
let resolverRow: { id: string; kitchen_id: string } | null = null;
function adminFrom(table: string) {
  const eq: Array<[string, unknown]> = [];
  let selected = '';
  const b: Record<string, unknown> = {};
  b.select = (cols: string) => {
    selected = cols;
    return b;
  };
  b.eq = (col: string, val: unknown) => {
    eq.push([col, val]);
    return b;
  };
  b.or = () => b;
  b.limit = () => b;
  b.is = () => b;
  b.maybeSingle = async () => {
    if (table === 'orders' && selected === 'id, kitchen_id') {
      return { data: resolverRow, error: null };
    }
    if (table === 'orders' && selected === 'session_id, table_number') {
      sessionReleases.push(String(eq.find(([c]) => c === 'id')?.[1]));
      return { data: { session_id: SESSION_ID, table_number: 'T5' }, error: null };
    }
    return {
      data: {
        subscription_plan: 'business',
        subscription_status: 'active',
        trial_ends_at: null,
        stripe_subscription_id: null,
        is_active: true,
        suspended_at: null,
        created_at: '2026-11-28T10:00:00Z',
      },
      error: null,
    };
  };
  return b;
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: adminFrom }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

class MockAuthError extends Error {}
const mockGetAuth = vi.fn();
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: (...a: unknown[]) => mockGetAuth(...a),
  AuthError: MockAuthError,
}));

const mockCloseSession = vi.fn();
vi.mock('@/services/order.service', async (importActual) => {
  const actual = await importActual<typeof import('@/services/order.service')>();
  return {
    createOrderService: (client: Parameters<typeof actual.createOrderService>[0]) => ({
      ...actual.createOrderService(client),
      closeSessionIfFullySettled: mockCloseSession,
    }),
  };
});
vi.mock('@/services/order-ready.service', () => ({
  createOrderReadyService: vi.fn(() => ({ notifyReady: vi.fn() })),
}));

/** Membre: `take` = detient orders.take (ecrit la table), sinon cuisine seule. */
function asMember(take: boolean) {
  mockGetAuth.mockResolvedValue({
    supabase: authedSupabase,
    user: { id: 'u-1' },
    levels: take ? { 'orders.take': 'full' } : { 'kitchen.track': 'full' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  sessionReleases.length = 0;
  afterCallbacks.length = 0;
  resolverRow = { id: ORDER_ID, kitchen_id: KITCHEN_ID };
});

describe('actionUpdateOrderStatus: ecriture par les vues', () => {
  it('identifiant de cuisine: ecrit sur kitchen_orders, jamais sur orders', async () => {
    asMember(false);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, KITCHEN_ID, 'preparing');
    expect(res.success).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0].table).toBe('kitchen_orders');
    expect(writes[0].payload).toEqual({ status: 'preparing' });
    expect(writes[0].eq).toContainEqual(['id', KITCHEN_ID]);
    expect(writes[0].eq).toContainEqual(['tenant_id', TENANT_ID]);
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('temoin: orders.id d un membre qui a orders.take: ecrit sur orders', async () => {
    asMember(true);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'preparing');
    expect(res.success).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0].table).toBe('orders');
    expect(writes[0].eq).toContainEqual(['id', ORDER_ID]);
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('ancien orders.id d un cuisinier: traduit, journalise, ecrit par la vue', async () => {
    asMember(false);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'preparing');
    expect(res.success).toBe(true);
    expect(writes[0].table).toBe('kitchen_orders');
    // L'ecriture est cle sur l'identifiant de cuisine, pas sur celui recu.
    expect(writes[0].eq).toContainEqual(['id', KITCHEN_ID]);
    expect(writes[0].eq).not.toContainEqual(['id', ORDER_ID]);
    expect(mockInfo).toHaveBeenCalledWith('cuisine_ecriture_par_vue_depuis_orders_id', {
      tenantId: TENANT_ID,
    });
  });

  it('servie: ecrit served_at par la vue et libere la table avec le VRAI orders.id', async () => {
    asMember(false);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, KITCHEN_ID, 'delivered');
    expect(res.success).toBe(true);
    expect(writes[0].table).toBe('kitchen_orders');
    expect(writes[0].payload.status).toBe('delivered');
    expect(typeof writes[0].payload.served_at).toBe('string');

    // La liberation est planifiee, pas faite en ligne.
    expect(afterCallbacks).toHaveLength(1);
    expect(sessionReleases).toEqual([]);
    await runScheduled();
    expect(sessionReleases).toEqual([ORDER_ID]);
    expect(sessionReleases).not.toContain(KITCHEN_ID);
    expect(mockCloseSession).toHaveBeenCalledWith(SESSION_ID, TENANT_ID, 'T5');
  });

  it('commande inconnue: Commande introuvable, rien n est ecrit', async () => {
    asMember(false);
    resolverRow = null;
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, KITCHEN_ID, 'preparing');
    expect(res.error).toBe('Commande introuvable');
    expect(writes).toHaveLength(0);
  });
});

describe('actionUpdateItemStatus: ecriture par les vues', () => {
  it('identifiant de cuisine: lignes ecrites sur kitchen_order_items, bornees au restaurant', async () => {
    asMember(false);
    const { actionUpdateItemStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateItemStatus(TENANT_ID, KITCHEN_ID, [ITEM_ID], 'ready');
    expect(res.success).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0].table).toBe('kitchen_order_items');
    expect(writes[0].payload).toEqual({ item_status: 'ready' });
    expect(writes[0].eq).toContainEqual(['order_id', KITCHEN_ID]);
    expect(writes[0].eq).toContainEqual(['tenant_id', TENANT_ID]);
  });

  it('temoin: orders.id d un membre qui a orders.take: lignes ecrites sur order_items', async () => {
    asMember(true);
    const { actionUpdateItemStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateItemStatus(TENANT_ID, ORDER_ID, [ITEM_ID], 'served');
    expect(res.success).toBe(true);
    expect(writes[0].table).toBe('order_items');
    expect(writes[0].eq).toContainEqual(['order_id', ORDER_ID]);
  });

  it('ancien orders.id d un cuisinier: traduit et ecrit par la vue des lignes', async () => {
    asMember(false);
    const { actionUpdateItemStatus } = await import('@/app/actions/orders');
    await actionUpdateItemStatus(TENANT_ID, ORDER_ID, [ITEM_ID], 'ready');
    expect(writes[0].table).toBe('kitchen_order_items');
    expect(writes[0].eq).toContainEqual(['order_id', KITCHEN_ID]);
    expect(mockInfo).toHaveBeenCalledWith('cuisine_ecriture_par_vue_depuis_orders_id', {
      tenantId: TENANT_ID,
    });
  });
});

describe('actionSetCourseHeld: ecriture par les vues', () => {
  it('identifiant de cuisine: plat tenu ecrit sur kitchen_order_items', async () => {
    asMember(false);
    const { actionSetCourseHeld } = await import('@/app/actions/orders');
    const res = await actionSetCourseHeld(TENANT_ID, KITCHEN_ID, 'main', true);
    expect(res.success).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((w) => w.table === 'kitchen_order_items')).toBe(true);
  });

  it('temoin: membre avec orders.take et orders.id: ecrit sur order_items', async () => {
    asMember(true);
    const { actionSetCourseHeld } = await import('@/app/actions/orders');
    const res = await actionSetCourseHeld(TENANT_ID, ORDER_ID, 'main', true);
    expect(res.success).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((w) => w.table === 'order_items')).toBe(true);
  });
});

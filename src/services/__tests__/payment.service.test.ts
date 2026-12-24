import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPaymentService } from '../payment.service';
import { ServiceError } from '../errors';

// Mock the logger to avoid Sentry imports in tests.
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// order.service is imported by payment.service for closeSessionIfFullySettled.
// Stub it so the one-way import does not pull the real DB-coupled logic.
vi.mock('../order.service', () => ({
  createOrderService: () => ({
    closeSessionIfFullySettled: vi.fn().mockResolvedValue(undefined),
  }),
}));

type LedgerRow = {
  id: string;
  amount: number;
  method: string;
  status: 'completed' | 'refunded';
  reference?: string | null;
  created_by: string | null;
  created_at: string;
};

type OrderRow = {
  id: string;
  total: number;
  tip_amount: number;
  display_currency: string | null;
  payment_status: string;
  paid_at: string | null;
  session_id: string | null;
  status: string;
};

/**
 * In-memory Supabase test double for the call shapes payment.service uses:
 *  - from('orders').select(cols).eq().eq().maybeSingle()
 *  - from('orders').update(obj).eq().eq()
 *  - from('payments').select(cols).eq().eq().order()
 *  - from('payments').insert(obj)
 */
function createMockSupabase(order: OrderRow, ledger: LedgerRow[] = []) {
  let seq = ledger.length;
  const usedKeys = new Set<string>();

  function selectBuilder(rows: () => unknown[]) {
    // Terminal-or-chainable on .eq, terminal on .maybeSingle / .order.
    const filters: Record<string, unknown> = {};
    const builder = {
      eq: vi.fn((column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      }),
      // select('id').eq()...eq('client_request_id', cle).limit(1): recherche de rejeu.
      limit: vi.fn(async () => ({
        data: rows().filter(
          (r) =>
            (r as { client_request_id?: string | null }).client_request_id ===
            filters.client_request_id,
        ),
        error: null,
      })),
      order: vi.fn(async () => ({ data: rows(), error: null })),
      maybeSingle: vi.fn(async () => ({ data: rows()[0] ?? null, error: null })),
    };
    return builder;
  }

  const from = vi.fn((table: string) => {
    if (table === 'orders') {
      return {
        select: vi.fn(() => selectBuilder(() => [order])),
        update: vi.fn((patch: Partial<OrderRow>) => {
          const apply = { eq: vi.fn() };
          // update().eq().eq() resolves; mutate the in-memory order on the last eq.
          // update().eq().eq() se resout; .neq('payment_status', 'paid') en plus
          // rend l'ecriture sans effet sur une commande deja soldee.
          const commit = (skip: boolean): Promise<{ error: null }> => {
            if (!skip) Object.assign(order, patch);
            return Promise.resolve({ error: null });
          };
          apply.eq = vi.fn(() => ({
            eq: vi.fn(() => ({
              neq: vi.fn((column: keyof OrderRow, value: unknown) =>
                commit(order[column] === value),
              ),
              then: (resolve: (v: { error: null }) => unknown, reject: (e: unknown) => unknown) =>
                commit(false).then(resolve, reject),
            })),
          }));
          return apply;
        }),
      };
    }
    if (table === 'payments') {
      return {
        select: vi.fn(() => selectBuilder(() => ledger)),
        insert: vi.fn(async (row: Omit<LedgerRow, 'id' | 'created_at'>) => {
          // Simule l'index unique (tenant_id, client_request_id): un rejeu porte
          // la meme cle et doit etre refuse par la BASE, pas par l'application.
          const key = (row as { client_request_id?: string | null }).client_request_id;
          if (key && usedKeys.has(key)) {
            return { error: { code: '23505', message: 'duplicate key' } };
          }
          if (key) usedKeys.add(key);
          seq += 1;
          ledger.push({
            id: `pay-${seq}`,
            amount: row.amount,
            method: row.method,
            status: row.status,
            created_by: row.created_by ?? null,
            created_at: new Date(2026, 5, 30, 12, 0, seq).toISOString(),
            client_request_id: key ?? null,
          } as LedgerRow);
          return { error: null };
        }),
      };
    }
    throw new Error(`Unexpected table ${table}`);
  });

  // Doublure en memoire de la BASE: record_tender et record_refund portent le
  // verrou, le plafond, le rejeu ET le recalcul du statut dans une transaction
  // (migration 20261204130100). La regle exacte est prouvee par pgTAP
  // (lot_commandes_encaissement.test.sql); ici on verifie que le service lui
  // delegue tout et traduit ses reponses.
  const net = () =>
    ledger.reduce((sum, t) => sum + (t.status === 'refunded' ? -t.amount : t.amount), 0);
  const recalc = () => {
    if (order.payment_status === 'comp') return;
    const refunded = ledger
      .filter((t) => t.status === 'refunded')
      .reduce((sum, t) => sum + t.amount, 0);
    const due = order.total + order.tip_amount;
    const n = net();
    const next =
      n <= 0 && refunded > 0 ? 'refunded' : n <= 0 ? 'pending' : n < due ? 'partial' : 'paid';
    if (next === 'paid' && !order.paid_at) order.paid_at = new Date().toISOString();
    order.payment_status = next;
  };
  const push = (amount: number, method: string, status: LedgerRow['status'], by: unknown) => {
    seq += 1;
    ledger.push({
      id: `pay-${seq}`,
      amount,
      method,
      status,
      created_by: (by as string | null) ?? null,
      created_at: new Date(2026, 5, 30, 12, 0, seq).toISOString(),
    });
  };

  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const key = args.p_client_request_id as string | null;
    if (name === 'record_tender') {
      if (key && usedKeys.has(key)) {
        return { data: { inserted: false, payment_status: order.payment_status }, error: null };
      }
      if (order.status === 'cancelled') {
        return { data: null, error: { code: '22023', hint: 'commande_annulee', message: 'x' } };
      }
      if (order.payment_status === 'comp') {
        return { data: null, error: { code: '22023', hint: 'commande_offerte', message: 'x' } };
      }
      const remaining = order.total + order.tip_amount - net();
      const amount = (args.p_amount as number | null) ?? remaining;
      if (amount > remaining) {
        return {
          data: null,
          error: { code: '22023', hint: 'payments_bound_balance', message: 'x' },
        };
      }
      if (key) usedKeys.add(key);
      push(amount, args.p_method as string, 'completed', args.p_created_by);
      recalc();
      return { data: { inserted: true, payment_status: order.payment_status }, error: null };
    }
    if (name !== 'record_refund') throw new Error(`Unexpected rpc ${name}`);
    if (key && usedKeys.has(key)) return { data: null, error: null };
    const amount = args.p_amount as number;
    if (amount > net()) {
      return {
        data: null,
        error: {
          code: '23514',
          message: 'Le montant du remboursement depasse le montant encaisse',
        },
      };
    }
    if (key) usedKeys.add(key);
    push(amount, args.p_method as string, 'refunded', args.p_created_by);
    recalc();
    return { data: `pay-${seq}`, error: null };
  });

  return { from, rpc, _order: order, _ledger: ledger };
}

function asSupabase(mock: ReturnType<typeof createMockSupabase>): SupabaseClient {
  return mock as unknown as SupabaseClient;
}

const TENANT = 'tenant-1';
const ORDER_ID = 'order-1';

function baseOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  // XAF is zero-decimal: amounts are whole numbers.
  return {
    id: ORDER_ID,
    total: 10000,
    tip_amount: 0,
    display_currency: 'XAF',
    payment_status: 'pending',
    paid_at: null,
    session_id: null,
    status: 'ready',
    ...overrides,
  };
}

describe('createPaymentService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // F5: le seul garde-fou etait cote interface. Un rejeu reseau ou une tablette
  // relancee inserait deux fois le montant total: la commande passait 'paid' avec
  // 20 000 encaisses pour 10 000 en caisse, et rien ne le signalait.
  it('recordTender rejette un second encaissement du total (F5)', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));

    const first = await service.recordTender(ORDER_ID, TENANT, {
      amount: 10000,
      method: 'cash',
      createdBy: 'admin-1',
    });
    expect(first.net).toBe(10000);
    expect(first.paymentStatus).toBe('paid');

    await expect(
      service.recordTender(ORDER_ID, TENANT, {
        amount: 10000,
        method: 'cash',
        createdBy: 'admin-1',
      }),
    ).rejects.toThrow('Montant supérieur au solde du');

    const after = await service.getSummary(ORDER_ID, TENANT);
    expect(after.net).toBe(10000);
    expect(after.net).toBe(after.due);
  });

  it('recordTender partial then completing -> partial then paid', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));

    const first = await service.recordTender(ORDER_ID, TENANT, {
      amount: 4000,
      method: 'cash',
      createdBy: 'admin-1',
    });
    expect(first.paymentStatus).toBe('partial');
    expect(first.net).toBe(4000);
    expect(first.due).toBe(10000);
    expect(mock._order.payment_status).toBe('partial');

    const second = await service.recordTender(ORDER_ID, TENANT, {
      amount: 6000,
      method: 'card',
      createdBy: 'admin-1',
    });
    expect(second.paymentStatus).toBe('paid');
    expect(second.net).toBe(10000);
    expect(mock._order.payment_status).toBe('paid');
    // C3: payment is decoupled from fulfillment - recompute must NOT touch status.
    expect(mock._order.status).toBe('ready');
    expect(mock._order.paid_at).not.toBeNull();
  });

  it('refund full -> refunded', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'paid', paid_at: 'x' }), [
      {
        id: 'pay-1',
        amount: 10000,
        method: 'cash',
        status: 'completed',
        created_by: 'admin-1',
        created_at: '2026-06-30T11:00:00.000Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));

    const summary = await service.refund(ORDER_ID, TENANT, {
      amount: 10000,
      method: 'cash',
      createdBy: 'admin-1',
    });
    expect(summary.paymentStatus).toBe('refunded');
    expect(summary.net).toBe(0);
    expect(summary.refunded).toBe(10000);
    expect(mock._order.payment_status).toBe('refunded');
  });

  it('partial refund after paid -> partial', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'paid', paid_at: 'x' }), [
      {
        id: 'pay-1',
        amount: 10000,
        method: 'cash',
        status: 'completed',
        created_by: 'admin-1',
        created_at: '2026-06-30T11:00:00.000Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));

    const summary = await service.refund(ORDER_ID, TENANT, {
      amount: 3000,
      method: 'cash',
      createdBy: 'admin-1',
    });
    expect(summary.paymentStatus).toBe('partial');
    expect(summary.net).toBe(7000);
    expect(mock._order.payment_status).toBe('partial');
  });

  it('over-refund (amount > net) -> ServiceError VALIDATION', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'paid', paid_at: 'x' }), [
      {
        id: 'pay-1',
        amount: 10000,
        method: 'cash',
        status: 'completed',
        created_by: 'admin-1',
        created_at: '2026-06-30T11:00:00.000Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));

    await expect(
      service.refund(ORDER_ID, TENANT, { amount: 12000, method: 'cash', createdBy: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(mock._ledger).toHaveLength(1); // no offsetting row inserted
  });

  it('recordTender on cancelled order -> CONFLICT', async () => {
    const mock = createMockSupabase(baseOrder({ status: 'cancelled' }));
    const service = createPaymentService(asSupabase(mock));

    await expect(
      service.recordTender(ORDER_ID, TENANT, {
        amount: 5000,
        method: 'cash',
        createdBy: 'admin-1',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mock._ledger).toHaveLength(0);
  });

  it('recordTender amount <= 0 -> VALIDATION', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));

    await expect(
      service.recordTender(ORDER_ID, TENANT, { amount: 0, method: 'cash', createdBy: 'admin-1' }),
    ).rejects.toBeInstanceOf(ServiceError);
    await expect(
      service.recordTender(ORDER_ID, TENANT, {
        amount: -100,
        method: 'cash',
        createdBy: 'admin-1',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('EUR order in minor units: due = total + tip; partial then paid', async () => {
    // EUR is 2-decimal. An order of 10.00 EUR + 2.50 EUR tip is stored as minor
    // units: total=1000, tip_amount=250. due must be 1250 (plain integer add).
    const mock = createMockSupabase(
      baseOrder({ display_currency: 'EUR', total: 1000, tip_amount: 250 }),
    );
    const service = createPaymentService(asSupabase(mock));

    const first = await service.recordTender(ORDER_ID, TENANT, {
      amount: 1000, // 10.00 EUR tendered (minor)
      method: 'card',
      createdBy: 'admin-1',
    });
    expect(first.due).toBe(1250);
    expect(first.net).toBe(1000);
    expect(first.paymentStatus).toBe('partial');

    const second = await service.recordTender(ORDER_ID, TENANT, {
      amount: 250, // remaining 2.50 EUR (minor)
      method: 'cash',
      createdBy: 'admin-1',
    });
    expect(second.net).toBe(1250);
    expect(second.paymentStatus).toBe('paid');
    expect(mock._order.payment_status).toBe('paid');
  });

  it('refund amount <= 0 -> VALIDATION', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'paid' }), [
      {
        id: 'pay-1',
        amount: 10000,
        method: 'cash',
        status: 'completed',
        created_by: 'admin-1',
        created_at: '2026-06-30T11:00:00.000Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));

    await expect(
      service.refund(ORDER_ID, TENANT, { amount: 0, method: 'cash', createdBy: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('summarize/getSummary short-circuits a stored comp -> paymentStatus comp', async () => {
    // A comped order has an EMPTY ledger; deriveStatus would relabel it 'pending'.
    // The short-circuit must surface 'comp' from the stored payment_status.
    const mock = createMockSupabase(baseOrder({ payment_status: 'comp' }));
    const service = createPaymentService(asSupabase(mock));

    const summary = await service.getSummary(ORDER_ID, TENANT);
    expect(summary.paymentStatus).toBe('comp');
    expect(summary.net).toBe(0);
    expect(summary.due).toBe(10000);
  });

  it('getSummary rend la reference de chaque versement (null pour les especes)', async () => {
    const mock = createMockSupabase(baseOrder(), [
      {
        id: 'pay-w',
        amount: 4000,
        method: 'wave',
        status: 'completed',
        reference: 'MP-2412',
        created_by: null,
        created_at: '2026-12-05T10:00:00Z',
      },
      {
        id: 'pay-c',
        amount: 1000,
        method: 'cash',
        status: 'completed',
        created_by: null,
        created_at: '2026-12-05T10:01:00Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));
    const summary = await service.getSummary(ORDER_ID, TENANT);
    expect(summary.tenders.map((t) => t.reference)).toEqual(['MP-2412', null]);
  });
});

/**
 * Dedicated in-memory double for compOrder (lot 3): the write is ONE database
 * function, `offrir_commande` (SECURITY INVOKER, all `orders` triggers apply),
 * which offers only a 'pending', non-cancelled order of the given tenant and
 * consumes a manager's authorization in the same transaction. The double
 * records the rpc arguments and applies the same filters.
 */
function createCompMock(order: OrderRow, rpcError: unknown = null) {
  const calls = {
    rpcArgs: null as Record<string, unknown> | null,
    rpcCount: 0,
  };

  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name !== 'offrir_commande') throw new Error(`Unexpected rpc ${name}`);
    calls.rpcCount += 1;
    calls.rpcArgs = args;
    if (rpcError) return { data: null, error: rpcError };
    const statut = (order as { status?: string }).status;
    if (
      args.p_tenant_id === TENANT &&
      order.payment_status === 'pending' &&
      statut !== 'cancelled'
    ) {
      Object.assign(order, {
        payment_status: 'comp',
        is_comp: true,
        comp_reason: args.p_reason,
        comp_amount: Number(order.total) + Number(order.tip_amount ?? 0),
      });
      return { data: true, error: null };
    }
    return { data: false, error: null };
  });

  const from = vi.fn((table: string) => {
    if (table === 'orders') {
      return {
        select: vi.fn(() => {
          const b: Record<string, unknown> = {};
          b.eq = vi.fn(() => b);
          b.maybeSingle = vi.fn(async () => ({ data: order, error: null }));
          return b;
        }),
      };
    }
    if (table === 'payments') {
      return {
        select: vi.fn(() => {
          const b: Record<string, unknown> = {};
          b.eq = vi.fn(() => b);
          b.order = vi.fn(async () => ({ data: [], error: null }));
          return b;
        }),
      };
    }
    throw new Error(`Unexpected table ${table}`);
  });

  return { from, rpc, _order: order, _calls: calls };
}

describe('createPaymentService - compOrder', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers a pending order through offrir_commande, tenant-scoped, comp_amount = due', async () => {
    const mock = createCompMock(baseOrder({ total: 8000, tip_amount: 500 }));
    const service = createPaymentService(mock as unknown as SupabaseClient);

    const result = await service.compOrder(ORDER_ID, TENANT, { reason: 'Geste commercial' });

    expect(result.comped).toBe(true);
    expect(result.summary.paymentStatus).toBe('comp');
    expect(mock._order.payment_status).toBe('comp');
    expect(mock._order).toMatchObject({ comp_amount: 8500 }); // total + tip
    expect(mock._calls.rpcArgs).toEqual({
      p_order_id: ORDER_ID,
      p_tenant_id: TENANT,
      p_reason: 'Geste commercial',
      p_autorisation: null,
    });
  });

  it('transmet l autorisation d un responsable (niveau borne, lot 3)', async () => {
    const mock = createCompMock(baseOrder());
    const service = createPaymentService(mock as unknown as SupabaseClient);
    await service.compOrder(ORDER_ID, TENANT, { reason: 'x', overrideId: 'aut-1' });
    expect(mock._calls.rpcArgs).toMatchObject({ p_autorisation: 'aut-1' });
  });

  it('une autorisation expiree devient UNAUTHORIZED, rien n est offert', async () => {
    const mock = createCompMock(baseOrder(), { code: '42501', hint: 'autorisation_invalide' });
    const service = createPaymentService(mock as unknown as SupabaseClient);
    await expect(
      service.compOrder(ORDER_ID, TENANT, { reason: 'x', overrideId: 'aut-1' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(mock._order.payment_status).toBe('pending');
  });

  it('refuse d offrir une commande ANNULEE', async () => {
    const mock = createCompMock(baseOrder({ status: 'cancelled' }));
    const service = createPaymentService(mock as unknown as SupabaseClient);

    await expect(service.compOrder(ORDER_ID, TENANT, { reason: 'x' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(mock._order.payment_status).toBe('pending');
  });

  it('throws CONFLICT on a paid order (use refund)', async () => {
    const mock = createCompMock(baseOrder({ payment_status: 'paid', paid_at: 'x' }));
    const service = createPaymentService(mock as unknown as SupabaseClient);

    await expect(service.compOrder(ORDER_ID, TENANT, { reason: 'x' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(mock._calls.rpcCount).toBe(0);
  });

  it('is an idempotent no-op when already comp (no write, no second side-effect)', async () => {
    const mock = createCompMock(baseOrder({ payment_status: 'comp' }));
    const service = createPaymentService(mock as unknown as SupabaseClient);

    const result = await service.compOrder(ORDER_ID, TENANT, { reason: 'x' });
    expect(result.comped).toBe(false);
    expect(result.summary.paymentStatus).toBe('comp');
    expect(mock._calls.rpcCount).toBe(0);
  });

  it('throws CONFLICT when the order is partially settled (the database filter misses)', async () => {
    const mock = createCompMock(baseOrder({ payment_status: 'partial' }));
    const service = createPaymentService(mock as unknown as SupabaseClient);

    await expect(service.compOrder(ORDER_ID, TENANT, { reason: 'x' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});

/**
 * F5, seconde moitie. Le plafond applicatif livre plus tot est un
 * read-then-write: il arrete le double-clic SERIALISE et rien d'autre. La
 * garantie contre un rejeu ou une concurrence reelle est portee par la base -
 * index unique (tenant_id, client_request_id) pour l'encaissement, verrou
 * SELECT ... FOR UPDATE dans record_refund pour le remboursement.
 */
describe('recordTender - une seule transaction en base (record_tender)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('delegue tout a record_tender, sans aucune ecriture directe', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));
    await service.recordTender(ORDER_ID, TENANT, {
      amount: 4000,
      method: 'cash',
      createdBy: 'admin-1',
      clientRequestId: 'cle-1',
    });
    expect(mock.rpc).toHaveBeenCalledWith('record_tender', {
      p_order_id: ORDER_ID,
      p_tenant_id: TENANT,
      p_amount: 4000,
      p_method: 'cash',
      p_client_request_id: 'cle-1',
      p_created_by: 'admin-1',
      p_require_pending: false,
      p_tip_ajout: 0,
      p_reference: null,
    });
    // Sans somme remise, la cle ne part pas (la fonction SQL prend alors NULL).
    expect(mock.rpc.mock.calls[0][1]).not.toHaveProperty('p_cash_tendered');
    // Lectures seulement: aucun insert ni update applicatif.
    for (const result of mock.from.mock.results) {
      const api = result.value as {
        insert?: ReturnType<typeof vi.fn>;
        update?: ReturnType<typeof vi.fn>;
      };
      expect(api.insert?.mock.calls.length ?? 0).toBe(0);
      expect(api.update?.mock.calls.length ?? 0).toBe(0);
    }
  });

  it('transmet la reference de la transaction a record_tender (ordre 2026-12-05)', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));
    await service.recordTender(ORDER_ID, TENANT, {
      amount: 4000,
      method: 'moov_money',
      reference: 'MOOV-2412',
    });
    expect(mock.rpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_method: 'moov_money', p_reference: 'MOOV-2412' }),
    );
  });

  it('un rejeu de la meme cle n ajoute aucun mouvement', async () => {
    const mock = createMockSupabase(baseOrder());
    const service = createPaymentService(asSupabase(mock));
    const tender = { amount: 4000, method: 'cash', clientRequestId: 'cle-1' };
    await service.recordTender(ORDER_ID, TENANT, tender);
    const replay = await service.recordTender(ORDER_ID, TENANT, tender);
    expect(mock._ledger).toHaveLength(1);
    expect(replay.net).toBe(4000);
  });

  it.each([
    [
      { code: '22023', hint: 'payments_bound_balance' },
      'VALIDATION',
      'Montant supérieur au solde du',
    ],
    [{ code: '22023', hint: 'commande_annulee' }, 'CONFLICT', 'annulée'],
    [{ code: '22023', hint: 'commande_offerte' }, 'CONFLICT', 'offerte'],
    [{ code: '22023', hint: 'payments_moyen_inconnu' }, 'VALIDATION', 'Moyen de paiement'],
    [{ code: '23505', hint: 'cle_autre_commande' }, 'CONFLICT', 'autre commande'],
    [{ code: '22023', hint: 'cle_autre_geste' }, 'VALIDATION', 'autre montant'],
    [{ code: '22023', hint: 'reference_manquante' }, 'VALIDATION', 'numéro de référence'],
    [{ code: '22023', hint: 'reference_invalide' }, 'VALIDATION', '4 à 64 caractères'],
    [{ code: '23505', hint: 'reference_deja_utilisee' }, 'CONFLICT', 'déjà servi'],
    [{ code: '42501' }, 'UNAUTHORIZED', 'droit'],
    [{ code: 'P0002' }, 'NOT_FOUND', 'introuvable'],
    [{ code: '08006' }, 'INTERNAL', 'Erreur'],
  ])('traduit le refus %o en %s', async (dbError, code, message) => {
    const mock = createMockSupabase(baseOrder());
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'x', ...dbError } } as never);
    const service = createPaymentService(asSupabase(mock));
    const error = await service
      .recordTender(ORDER_ID, TENANT, { amount: 1000, method: 'cash' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).toContain(message);
  });

  it('le remboursement passe par record_refund et le statut suit sans ecriture applicative', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'paid', paid_at: 'x' }), [
      {
        id: 'pay-1',
        amount: 10000,
        method: 'cash',
        status: 'completed',
        created_by: null,
        created_at: '2026-06-30T11:00:00.000Z',
      },
    ]);
    const service = createPaymentService(asSupabase(mock));
    const summary = await service.refund(ORDER_ID, TENANT, { amount: 2000, method: 'cash' });
    expect(mock.rpc).toHaveBeenCalledWith('record_refund', expect.any(Object));
    expect(summary.paymentStatus).toBe('partial');
  });
});

describe('cancelComp (D9) - la base decide et trace', () => {
  it('delegue a cancel_comp et rend true sur une vraie annulation', async () => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'comp' }));
    mock.rpc.mockResolvedValueOnce({ data: { cancelled: true }, error: null } as never);
    const service = createPaymentService(asSupabase(mock));
    await expect(service.cancelComp(ORDER_ID, TENANT, 'Mauvaise table')).resolves.toBe(true);
    expect(mock.rpc).toHaveBeenCalledWith('cancel_comp', {
      p_order_id: ORDER_ID,
      p_tenant_id: TENANT,
      p_reason: 'Mauvaise table',
    });
  });

  it.each([
    [{ code: '22023', hint: 'offert_hors_journee' }, 'CONFLICT'],
    [{ code: '42501' }, 'UNAUTHORIZED'],
    [{ code: '22023' }, 'VALIDATION'],
    [{ code: 'P0002' }, 'NOT_FOUND'],
  ])('traduit le refus %o en %s', async (dbError, code) => {
    const mock = createMockSupabase(baseOrder({ payment_status: 'comp' }));
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'x', ...dbError } } as never);
    const service = createPaymentService(asSupabase(mock));
    await expect(service.cancelComp(ORDER_ID, TENANT, 'Motif')).rejects.toMatchObject({ code });
  });
});

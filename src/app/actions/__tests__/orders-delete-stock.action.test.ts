import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceError } from '@/services/errors';

// Supprimer une commande non payee laissait ses ingredients deduits (audit du
// stock, 27/12/2026) : 2 poulets supprimes, 800 g perdus sans alerte. La
// suppression passe donc par l'annulation, puis rend le stock, puis efface.

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: (fn: () => Promise<void>) => void fn() }));
vi.mock('@/lib/inventory/schedule-low-stock-check', () => ({ scheduleLowStockCheck: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(async () => undefined),
  TenantLockedError: class TenantLockedError extends Error {},
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: vi.fn(async () => true),
  MFA_REQUIRED_MESSAGE: 'mfa',
}));
vi.mock('@/lib/auth/resolve-admin-permission', () => ({
  resolveAdminPermission: vi.fn(async () => ({ allowed: true })),
}));

const { calls, closeSession, cancelOrder, restockOrder, release, auditLog, state } = vi.hoisted(
  () => {
    const calls: string[] = [];
    return {
      calls,
      closeSession: vi.fn(async () => calls.push('table')),
      cancelOrder: vi.fn(),
      restockOrder: vi.fn(),
      release: vi.fn(),
      auditLog: vi.fn(),
      state: { orders: [] as Array<Record<string, unknown>> },
    };
  },
);
vi.mock('@/services/order.service', () => ({
  createOrderService: () => ({ cancelOrder, closeSessionIfFullySettled: closeSession }),
}));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ restockOrder }),
}));
vi.mock('@/services/coupon.service', () => ({
  createCouponService: () => ({ releaseForCancelledOrder: release }),
}));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: auditLog }) }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) },
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'in', 'limit']) c[m] = vi.fn(() => c);
      c.then = (ok: (v: { data: unknown; error: unknown }) => unknown) =>
        ok({ data: table === 'orders' ? state.orders : [], error: null });
      c.delete = vi.fn(() => ({
        in: async () => {
          calls.push('delete');
          return { error: null, count: state.orders.length };
        },
      }));
      return c;
    },
  })),
}));

import { actionDeleteOrders } from '@/app/actions/orders';

const TENANT = '22222222-2222-4222-a222-222222222222';
const id = (i: number): string => `33333333-3333-4333-a333-${String(i).padStart(12, '0')}`;
const order = (i: number, status: string): Record<string, unknown> => ({
  id: id(i),
  tenant_id: TENANT,
  payment_status: 'pending',
  status,
  order_number: `CMD-${i}`,
});

describe('actionDeleteOrders rend le stock avant de supprimer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    state.orders = [order(1, 'pending')];
    cancelOrder.mockImplementation(async () => {
      calls.push('cancel');
      return true;
    });
    restockOrder.mockImplementation(async () => {
      calls.push('restock');
      return 1;
    });
    release.mockImplementation(async () => {
      calls.push('coupon');
      return false;
    });
  });

  it('commande en attente : annulee, stock rendu, puis supprimee', async () => {
    expect(await actionDeleteOrders([id(1)])).toEqual({ success: true, deletedCount: 1 });
    expect(calls).toEqual(['cancel', 'coupon', 'restock', 'delete']);
    expect(restockOrder).toHaveBeenCalledWith(id(1), TENANT, 'u-1');
    expect(release).toHaveBeenCalledWith(id(1), TENANT);
  });

  it('le journal garde le statut d avant', async () => {
    await actionDeleteOrders([id(1)]);
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog.mock.calls[0][0]).toMatchObject({
      entityId: id(1),
      oldData: { status: 'pending' },
      newData: { status: 'cancelled', order_number: 'CMD-1' },
    });
  });

  it('deja annulee : pas de seconde annulation, la remise est rejouee', async () => {
    state.orders = [order(1, 'cancelled')];
    expect((await actionDeleteOrders([id(1)])).success).toBe(true);
    expect(calls).toEqual(['coupon', 'restock', 'delete']);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('suppression groupee : chaque commande rend son stock une fois', async () => {
    state.orders = Array.from({ length: 25 }, (_, i) => order(i, 'pending'));
    expect((await actionDeleteOrders(state.orders.map((o) => o.id as string))).success).toBe(true);
    expect(new Set(restockOrder.mock.calls.map((c) => c[0])).size).toBe(25);
    expect(restockOrder).toHaveBeenCalledTimes(25);
    expect(calls.at(-1)).toBe('delete');
  });

  it('paiement arrive entre-temps : refus lisible, rien n est rendu ni supprime', async () => {
    cancelOrder.mockRejectedValue(new ServiceError('Une commande payée', 'CONFLICT'));
    expect(await actionDeleteOrders([id(1)])).toEqual({ error: 'CMD-1 : Une commande payée.' });
    expect(calls).toEqual([]);
  });

  it('stock non rendu : rien n est supprime, le message ne montre pas la panne', async () => {
    restockOrder.mockRejectedValue(new ServiceError('Erreur restockage commande', 'INTERNAL'));
    const res = await actionDeleteOrders([id(1)]);
    expect(res.success).toBeUndefined();
    expect(res.error).toMatch(/Rien n'a été supprimé : le stock n'a pas pu être remis à jour/);
    expect(calls).toEqual(['cancel', 'coupon']);
  });

  it('un refus arrete le lot et le message dit ce qui a pu changer', async () => {
    state.orders = Array.from({ length: 25 }, (_, i) => order(i, 'pending'));
    cancelOrder.mockRejectedValueOnce(new ServiceError('Droit manquant', 'UNAUTHORIZED'));
    const res = await actionDeleteOrders(state.orders.map((o) => o.id as string));
    expect(res.error).toBe(
      "CMD-0 : Droit manquant. Aucune commande n'a été supprimée, mais certaines ont pu être annulées.",
    );
    expect(cancelOrder).toHaveBeenCalledTimes(10);
    expect(calls).not.toContain('delete');
  });

  it('effacee entre-temps par un collegue : le reste du lot part quand meme', async () => {
    state.orders = [order(1, 'pending'), order(2, 'pending')];
    cancelOrder.mockRejectedValueOnce(new ServiceError('Commande introuvable', 'NOT_FOUND'));
    expect((await actionDeleteOrders([id(1), id(2)])).success).toBe(true);
    expect(calls.at(-1)).toBe('delete');
  });

  it('second clic : la seconde annulation ne touche rien, aucune trace en double', async () => {
    cancelOrder.mockResolvedValueOnce(true).mockResolvedValue(false);
    await actionDeleteOrders([id(1)]);
    await actionDeleteOrders([id(1)]);
    expect(auditLog).toHaveBeenCalledTimes(1);
  });

  it('la table est liberee apres la suppression, une fois par visite', async () => {
    state.orders = [1, 2].map((i) => ({
      ...order(i, 'pending'),
      session_id: 's-1',
      table_number: '4',
    }));
    await actionDeleteOrders([id(1), id(2)]);
    await vi.waitFor(() => expect(closeSession).toHaveBeenCalledTimes(1));
    expect(closeSession).toHaveBeenCalledWith('s-1', TENANT, '4');
    expect(calls.indexOf('table')).toBeGreaterThan(calls.indexOf('delete'));
  });
});

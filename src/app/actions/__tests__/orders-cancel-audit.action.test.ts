import { describe, it, expect, vi, beforeEach } from 'vitest';

// La ligne d'annulation du journal est ecrite par la base (declencheur
// trg_journal_commande_annulee) : l'application ne l'ecrit plus, sinon elle serait
// en double. Le VRAI service d'audit reste disponible; seule la base est simulee.

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';
const ORDER_ID = '33333333-3333-4333-a333-333333333333';
const OVERRIDE_ID = '44444444-4444-4444-a444-444444444444';

const m = vi.hoisted(() => ({
  insert: vi.fn(),
  cancelOrder: vi.fn(),
  release: vi.fn(),
  member: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: m.logError, warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: m.member,
  AuthError: class AuthError extends Error {},
}));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(),
  assertTenantServingForKitchen: vi.fn(async () => false),
  TenantLockedError: class TenantLockedError extends Error {},
}));
vi.mock('@/lib/plans/assert-feature', () => ({ isFeatureEntitled: vi.fn(async () => false) }));
vi.mock('@/services/order.service', () => ({
  createOrderService: () => ({ cancelOrder: m.cancelOrder }),
}));
vi.mock('@/services/coupon.service', () => ({
  createCouponService: () => ({ releaseForCancelledOrder: m.release }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const c: Record<string, unknown> = { insert: m.insert.bind(null, table) };
      for (const k of ['select', 'eq', 'or', 'limit']) c[k] = () => c;
      c.maybeSingle = async () => ({
        data: { id: ORDER_ID, kitchen_id: null, order_number: 'CMD-007', status: 'preparing' },
        error: null,
      });
      return c;
    },
  }),
}));

import { ServiceError } from '@/services/errors';
import { actionUpdateOrderStatus } from '../orders';

const signedIn = (cancel: 'full' | 'limited') =>
  m.member.mockResolvedValue({
    supabase: {},
    user: { id: 'u-1', email: 'gerant@resto.test' },
    levels: { 'orders.take': 'full', 'orders.cancel': cancel },
    postes: ['manager', 'cashier'],
  });

describe('actionUpdateOrderStatus: journal des annulations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signedIn('full');
    m.cancelOrder.mockResolvedValue(true);
    m.release.mockResolvedValue(true);
    m.insert.mockResolvedValue({ error: null });
  });

  it('annulee : l annulation a lieu, aucune ligne ecrite par l application', async () => {
    expect(await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).toEqual({
      success: true,
    });
    expect(m.cancelOrder).toHaveBeenCalledWith(ORDER_ID, TENANT_ID, undefined);
    expect(m.release).toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
  });

  it('deja annulee (second appui) : aucune ligne', async () => {
    m.cancelOrder.mockResolvedValue(false);
    expect((await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).success).toBe(true);
    expect(m.insert).not.toHaveBeenCalled();
  });

  it('refusee : aucune ligne', async () => {
    m.cancelOrder.mockRejectedValue(new ServiceError('Commande payee', 'CONFLICT'));
    expect((await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).success).toBeFalsy();
    expect(m.insert).not.toHaveBeenCalled();
  });

  it('poste borne, avec le code d un responsable : la base ecrit la ligne, pas l action', async () => {
    signedIn('limited');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled', OVERRIDE_ID);
    expect(res.success).toBe(true);
    expect(m.cancelOrder).toHaveBeenCalledWith(ORDER_ID, TENANT_ID, OVERRIDE_ID);
    expect(m.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['refuse', () => Promise.resolve({ error: { message: 'non' } })],
    ['injoignable', () => Promise.reject(new Error('reseau'))],
  ])('journal %s : la commande est annulee sans y ecrire', async (_cas, reponse) => {
    m.insert.mockImplementation(reponse);
    expect(await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).toEqual({
      success: true,
    });
    expect(m.cancelOrder).toHaveBeenCalledWith(ORDER_ID, TENANT_ID, undefined);
    expect(m.release).toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
    expect(m.logError).not.toHaveBeenCalled();
  });
});

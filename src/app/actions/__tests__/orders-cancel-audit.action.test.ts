import { describe, it, expect, vi, beforeEach } from 'vitest';

// Une annulation faite dans l'application laisse une ligne au journal, avec son
// auteur. Le VRAI service d'audit tourne; seule la base est simulee.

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

  it('annulee : une ligne, avec l auteur, son poste et la commande', async () => {
    expect(await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).toEqual({
      success: true,
    });
    expect(m.insert).toHaveBeenCalledTimes(1);
    expect(m.insert).toHaveBeenCalledWith(
      'audit_log',
      expect.objectContaining({
        tenant_id: TENANT_ID,
        user_id: 'u-1',
        user_email: 'gerant@resto.test',
        user_role: 'manager+cashier',
        action: 'update',
        entity_type: 'order',
        entity_id: ORDER_ID,
        old_data: { status: 'preparing' },
        new_data: { status: 'cancelled', order_number: 'CMD-007' },
      }),
    );
  });

  it('la reponse attend que la ligne soit ecrite', async () => {
    let written = () => {};
    m.insert.mockReturnValue(new Promise((ok) => (written = () => ok({ error: null }))));
    let answered = false;
    const pending = actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled').then(() => {
      answered = true;
    });
    await vi.waitFor(() => expect(m.insert).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok, 0));
    expect(answered).toBe(false);
    written();
    await pending;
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
  ])('journal %s : la commande reste annulee, l erreur est enregistree', async (_cas, reponse) => {
    m.insert.mockImplementation(reponse);
    expect(await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled')).toEqual({
      success: true,
    });
    expect(m.release).toHaveBeenCalled();
    expect(m.logError).toHaveBeenCalledWith(
      expect.stringContaining('Audit log insert'),
      expect.anything(),
      expect.objectContaining({ entityId: ORDER_ID }),
    );
  });
});

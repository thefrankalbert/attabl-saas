import { describe, it, expect, vi, beforeEach } from 'vitest';

// Coupure du restaurant (A-02): la garde est simulee ici, sa logique est testee
// dans lib/billing/__tests__/assert-tenant-serving.test.ts.
const { mockAssertServing } = vi.hoisted(() => ({ mockAssertServing: vi.fn() }));
// actions/orders.ts reaches push.service (server-only) via order-ready.service.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/billing/assert-tenant-serving', async () => {
  const { AuthError } = await import('@/lib/auth/get-session');
  class TenantLockedError extends AuthError {
    constructor(message = 'Ce restaurant est temporairement indisponible') {
      super(message, 403);
    }
  }
  return { assertTenantServing: mockAssertServing, TenantLockedError };
});

// Supprimer une note impayee revient a l'annuler: un geste d'argent. La base
// exige l'autorite d'argent (MONEY_PERMISSIONS, les quatre droits ensemble)
// pour supprimer une commande et ses articles; l'action doit refuser AVANT,
// sinon un membre refuse par la base recevait un succes alors que la RLS
// n'avait rien supprime. La vraie resolution des droits tourne ici : seul le
// client Supabase est simule (ligne de membre et reglages des postes).

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('next-intl/server', () => ({
  // `orderRefusals` rend le vrai texte francais : c'est lui que ces essais verifient.
  getTranslations: async (namespace: string) => {
    const { default: fr } = await import('@/messages/fr-FR.json');
    const refusals: Record<string, string> = fr.orderRefusals;
    return (key: string, values: Record<string, unknown> = {}) =>
      namespace === 'orderRefusals'
        ? refusals[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]))
        : `traduit:${key}`;
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/services/coupon.service', () => ({
  createCouponService: () => ({ releaseForCancelledOrder: vi.fn(async () => false) }),
}));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: vi.fn(),
  AuthError: class AuthError extends Error {},
}));
vi.mock('@/services/order.service', () => ({
  createOrderService: () => ({ cancelOrder: vi.fn(async () => true) }),
}));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ restockOrder: vi.fn(async () => 0) }),
}));
vi.mock('@/services/payment.service', () => ({ createPaymentService: vi.fn() }));
vi.mock('@/services/order-annotation.service', () => ({ createOrderAnnotationService: vi.fn() }));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: vi.fn() }) }));

const { mockDelete, ledger } = vi.hoisted(() => ({
  mockDelete: vi.fn(),
  ledger: {
    // Ligne `admin_users` de l'appelant (postes + reglage par personne).
    member: { postes: ['manager'], permission_overrides: null } as {
      postes: string[];
      permission_overrides: Record<string, boolean> | null;
    },
    rows: [] as Array<{ order_id: string }>,
    status: 'pending',
    // Nombre de commandes que la base supprime vraiment (`count`).
    deletedCount: 1 as number | null,
    // La relecture qui suit une suppression incomplete echoue.
    rereadFails: false,
    ordersReads: 0,
  },
}));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';
const ORDER_ID = '33333333-3333-4333-a333-333333333333';

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) },
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'in', 'limit']) c[m] = vi.fn(() => c);
      const rows =
        table === 'orders'
          ? [{ id: ORDER_ID, tenant_id: TENANT_ID, payment_status: ledger.status }]
          : table === 'payments'
            ? ledger.rows
            : [];
      c.then = (ok: (v: { data: unknown; error: unknown }) => unknown) => {
        if (table === 'orders' && ++ledger.ordersReads > 1 && ledger.rereadFails) {
          return ok({ data: null, error: { message: 'timeout' } });
        }
        return ok({ data: rows, error: null });
      };
      c.maybeSingle = vi.fn(async () => ({
        data:
          table === 'admin_users'
            ? {
                id: 'admin-1',
                postes: ledger.member.postes,
                permission_overrides: ledger.member.permission_overrides,
                is_super_admin: false,
                role: null,
              }
            : null,
        error: null,
      }));
      c.delete = vi.fn((opts?: unknown) => {
        mockDelete(table, opts);
        return { in: async () => ({ error: null, count: ledger.deletedCount }) };
      });
      return c;
    },
  })),
}));

import { actionDeleteOrders } from '@/app/actions/orders';
import { TenantLockedError } from '@/lib/billing/assert-tenant-serving';

describe('actionDeleteOrders: supprimer exige Annuler en entier (lot 3, F.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ledger.member = { postes: ['manager'], permission_overrides: null };
    ledger.rows = [];
    ledger.status = 'pending';
    ledger.deletedCount = 1;
    ledger.rereadFails = false;
    ledger.ordersReads = 0;
  });

  it('gerant (poste manager): supprime la commande (articles en cascade), compte exige', async () => {
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBe(true);
    expect(res.deletedCount).toBe(1);
    expect(mockDelete).toHaveBeenCalledWith('orders', { count: 'exact' });
    // Plus de suppression des articles AVANT la commande: si la base refusait
    // la commande, elle restait sans ses articles.
    expect(mockDelete).not.toHaveBeenCalledWith('order_items', expect.anything());
  });

  it('caissier par defaut (Annuler borne): refuse, rien n est supprime (temoin: le gerant passe)', async () => {
    ledger.member = { postes: ['cashier'], permission_overrides: null };
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.error).toBe('traduit:deleteNeedsCancelFull');
    expect(res.success).toBeUndefined();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  // Jamais par code : Remise ou Rembourser en entier n'ouvrent pas la suppression.
  it.each(['orders.refund', 'orders.discount'])(
    'caissier avec %s seul en plus: refuse, rien n est supprime',
    async (code) => {
      ledger.member = { postes: ['cashier'], permission_overrides: { [code]: true } };
      const res = await actionDeleteOrders([ORDER_ID]);
      expect(res.error).toBe('traduit:deleteNeedsCancelFull');
      expect(mockDelete).not.toHaveBeenCalled();
    },
  );

  it('caissier avec Annuler en entier: supprime (plus besoin des quatre droits)', async () => {
    ledger.member = { postes: ['cashier'], permission_overrides: { 'orders.cancel': true } };
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBe(true);
    expect(mockDelete).toHaveBeenCalledWith('orders', { count: 'exact' });
  });

  it('gerant a qui le proprietaire retire orders.cancel: refuse', async () => {
    ledger.member = { postes: ['manager'], permission_overrides: { 'orders.cancel': false } };
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.error).toBe('traduit:deleteNeedsCancelFull');
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('temoin: gerant a qui l on retire orders.refund supprime encore', async () => {
    ledger.member = { postes: ['manager'], permission_overrides: { 'orders.refund': false } };
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBe(true);
  });

  // Second contre-audit: un paiement arrive entre la verification du registre
  // et la suppression. La politique DELETE refuse la commande sans erreur
  // (0 ligne): l'action doit le dire au lieu d'annoncer "supprimee".
  it('la base refuse la suppression (0 ligne): erreur honnete, pas de succes', async () => {
    ledger.deletedCount = 0;
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBeUndefined();
    expect(res.deletedCount).toBe(0);
    expect(res.error).toMatch(/n\'ont pas été supprimées/);
  });

  it('restaurant coupe: refuse avec le message de coupure, rien n est supprime', async () => {
    mockAssertServing.mockRejectedValueOnce(new TenantLockedError());
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.error).toBe('Ce restaurant est temporairement indisponible');
    expect(res.success).toBeUndefined();
    expect(mockAssertServing).toHaveBeenCalledWith(TENANT_ID);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('commande partial avec un acompte au registre: refusee, rien n est supprime', async () => {
    ledger.status = 'partial';
    ledger.rows = [{ order_id: ORDER_ID }];
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBeUndefined();
    // Message exact meme pour une commande deja annulee et remboursee: il ne
    // renvoie pas vers un geste impossible (contre-audit du lot A).
    expect(res.error).toBe('Cette commande a reçu des paiements, elle ne peut pas être supprimée.');
    expect(mockDelete).not.toHaveBeenCalled();
  });

  // Troisieme contre-audit: si la relecture apres une suppression incomplete
  // echoue, l'action ne repond pas succes et invite a recharger la page.
  it('suppression incomplete et relecture en echec: erreur, pas de succes', async () => {
    ledger.deletedCount = 0;
    ledger.rereadFails = true;
    const res = await actionDeleteOrders([ORDER_ID]);
    expect(res.success).toBeUndefined();
    expect(res.error).toMatch(/Rechargez la page/);
  });
});

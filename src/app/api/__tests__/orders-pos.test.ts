import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { NextResponse } from 'next/server';
import { canAccessFeature } from '@/lib/plans/features';
import { checkAndNotifyLowStock } from '@/services/notification.service';
import * as Sentry from '@sentry/nextjs';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

// --- Mock external dependencies --------------------------------
// after() runs its callback inline; NextResponse kept real.
vi.mock('next/server', async (importActual) => {
  const actual = await importActual<typeof import('next/server')>();
  return {
    ...actual,
    after: (cb: () => unknown) => {
      void cb();
    },
  };
});

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const mockRateLimitCheck = vi.fn<() => Promise<{ success: boolean }>>();
vi.mock('@/lib/rate-limit', () => ({
  orderLimiter: { check: (...args: unknown[]) => mockRateLimitCheck(...(args as [])) },
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

vi.mock('@/lib/csrf', () => ({
  verifyOrigin: vi.fn(() => null),
}));

// Authenticated POS user + session-derived tenant (IDOR prevention).
class MockAuthError extends Error {}
const mockGetAuthUser = vi.fn();
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserWithTenant: () => mockGetAuthUser(),
  AuthError: MockAuthError,
}));

// --- Order service mock ----------------------------------------
const mockFindByClientRequestId = vi.fn();
const mockValidateOrderItems = vi.fn();
const mockDeterminePreparationZone = vi.fn();
const mockCreateOrderWithItems = vi.fn();
const mockCloseSession = vi.fn();
vi.mock('@/services/order.service', () => ({
  createOrderService: vi.fn(() => ({
    findOrderByClientRequestId: mockFindByClientRequestId,
    validateOrderItems: mockValidateOrderItems,
    determinePreparationZone: mockDeterminePreparationZone,
    createOrderWithItems: mockCreateOrderWithItems,
    releaseStaleSessions: vi.fn(),
    closeSessionIfFullySettled: mockCloseSession,
    revertPaidFlip: vi.fn(),
  })),
}));

vi.mock('@/services/coupon.service', () => ({
  createCouponService: vi.fn(() => ({
    validateCoupon: vi.fn(),
    claimUsage: vi.fn(),
    unclaimUsage: vi.fn(),
    recordRedemption: vi.fn(),
  })),
}));

// The order-feature plan gate is exercised in its own unit test, so keep it
// inert here (no-op assert).
vi.mock('@/services/plan-enforcement.service', () => ({
  assertOrderFeaturesAllowed: vi.fn(),
}));

const mockCalculateOrderTotal = vi.fn();
vi.mock('@/lib/pricing/tax', () => ({
  calculateOrderTotal: (...args: unknown[]) => mockCalculateOrderTotal(...args),
}));

// --- Inventory service mock ------------------------------------
const mockDestockOrder = vi.fn<() => Promise<number>>();
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: vi.fn(() => ({ destockOrder: mockDestockOrder })),
}));

vi.mock('@/services/notification.service', () => ({
  checkAndNotifyLowStock: vi.fn().mockResolvedValue(undefined),
  notifyDestockFailed: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
}));

vi.mock('@/lib/plans/features', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/plans/features')>()),
  canAccessFeature: vi.fn(() => false),
}));

// --- Menu items query mock -------------------------------------
const mockAssignIfFree = vi.fn();
vi.mock('@/services/assignment.service', () => ({
  createAssignmentService: vi.fn(() => ({ assignIfFree: mockAssignIfFree })),
}));

const mockFetchMenuItems = vi.fn();
vi.mock('@/lib/menu-items-query', () => ({
  fetchMenuItemsByIds: (...args: unknown[]) => mockFetchMenuItems(...args),
}));

// Ligne `notifications` ecrite par la route: capturee pour en lire le corps.
const mockNotificationInsert = vi.hoisted(() =>
  vi.fn<(row: Record<string, unknown>) => Promise<{ error: null }>>(() =>
    Promise.resolve({ error: null }),
  ),
);

// --- Admin Supabase client mock (chainable) --------------------
// admin_users -> single(); tenants -> single(); notifications -> insert() thenable.
const mockAdminUserRow: {
  data: {
    id: string;
    tenant_id: string;
    postes: string[];
    permission_overrides: null;
    is_super_admin: boolean;
    role: string;
  };
} = {
  data: {
    id: 'server-1',
    tenant_id: 'tenant-abc',
    postes: ['cashier'],
    permission_overrides: null,
    is_super_admin: false,
    role: 'staff',
  },
};

/**
 * Pose les postes du membre de caisse a la fois pour la session (postes, niveaux
 * calcules par le VRAI getEffectiveLevels) et pour la ligne admin_users relue
 * par resolveAdminPermission (garde `orders.pay`). Une seule source de verite.
 */
function asPostes(postes: Poste[]): void {
  mockAdminUserRow.data.postes = postes;
  mockGetAuthUser.mockResolvedValue({
    tenantId: 'tenant-abc',
    user: { id: 'user-1' },
    postes,
    isOwner: false,
    levels: getEffectiveLevels({ postes }),
    adminUserId: 'server-1',
  });
}
interface MockTenantRow {
  is_active: boolean;
  suspended_at: string | null;
  currency: string;
  tax_rate: number;
  service_charge_rate: number;
  enable_tax: boolean;
  enable_service_charge: boolean;
  subscription_plan: string;
  subscription_status: string | null;
  trial_ends_at: string | null;
}

const mockTenantRow: { data: MockTenantRow | null; error: null } = {
  data: {
    // Verrous de coupure: la caisse les lit maintenant AVANT tout effet de bord.
    // Une fixture qui les omet decrit un restaurant coupe, pas un restaurant qui
    // sert - et ferait echouer toute cette suite en 403.
    is_active: true,
    suspended_at: null,
    currency: 'XAF',
    tax_rate: 0,
    service_charge_rate: 0,
    enable_tax: false,
    enable_service_charge: false,
    subscription_plan: 'business',
    subscription_status: 'active',
    trial_ends_at: null,
  },
  error: null,
};

function makeChain(resolved: unknown) {
  const chain: Record<string, unknown> = {};
  // `neq` et `in` sont les maillons des gardes d'encaissement (ne pas regler une
  // commande annulee; compter 'pending' ET 'partial' comme de l'argent du).
  for (const m of ['select', 'eq', 'neq', 'in', 'is', 'order', 'limit', 'update']) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn().mockResolvedValue(resolved);
  chain.maybeSingle = vi.fn().mockResolvedValue(resolved);
  return chain;
}

// Chaine STABLE pour `orders`: le defaut en creait une neuve a chaque appel, si
// bien que les maillons de l'UPDATE d'encaissement n'etaient observables par
// aucun test. `vi.clearAllMocks()` vide l'historique entre deux tests mais
// conserve l'implementation, donc une chaine de portee module est sure ici.
const ordersChain = makeChain({ data: null, error: null });

// Active table '5' of the restaurant; set data to null for an unknown table.
const mockTableRow: { data: { id: string } | null; error: null } = {
  data: { id: 'table-5' },
  error: null,
};

const mockAdminRpc = vi.fn(() => Promise.resolve({ data: true, error: null }));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    rpc: mockAdminRpc,
    from: vi.fn((table: string) => {
      if (table === 'admin_users') return makeChain(mockAdminUserRow);
      if (table === 'tenants') return makeChain(mockTenantRow);
      if (table === 'orders') return ordersChain;
      // The table sent with a dine-in order must exist (checkDineInTable).
      if (table === 'tables') return makeChain(mockTableRow);
      if (table === 'notifications') {
        return { insert: mockNotificationInsert };
      }
      return makeChain({ data: null, error: null });
    }),
  })),
}));

// --- Helpers ---------------------------------------------------
const MENU_ITEM_ID = '11111111-1111-4111-a111-111111111111';

function validPosBody() {
  return {
    table_number: '5',
    status: 'pending' as const,
    service_type: 'dine_in' as const,
    items: [{ menu_item_id: MENU_ITEM_ID, quantity: 2 }],
  };
}

function createMockRequest(body: unknown): Request {
  return new Request('http://localhost/api/orders/pos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'http://localhost' },
    body: JSON.stringify(body),
  });
}

async function parseResponse(
  response: NextResponse,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

// --- Test Suite - POS auto-destock wiring ----------------------
describe('POST /api/orders/pos - auto-destock wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    asPostes(['cashier']);
    mockFindByClientRequestId.mockResolvedValue(null);
    // State read back after the payment UPDATE (the mocked UPDATE flips no row):
    // already paid, so a payment reads as booked unless a test says otherwise.
    ordersChain.maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: { payment_status: 'paid', status: 'pending' }, error: null });
    mockFetchMenuItems.mockResolvedValue({
      data: [
        {
          id: MENU_ITEM_ID,
          name: 'Pizza',
          name_en: null,
          price: 5000,
          is_available: true,
          category_id: 'cat-1',
        },
      ],
      error: null,
    });
    mockValidateOrderItems.mockResolvedValue({
      validatedTotal: 10000,
      verifiedPrices: new Map(),
      itemCategoryMap: new Map(),
    });
    mockDeterminePreparationZone.mockResolvedValue({
      orderZone: 'kitchen',
      categoryZoneMap: new Map(),
    });
    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      discountAmount: 0,
      total: 10000,
    });
    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-pos-1',
      orderNumber: 'POS-001',
      total: 10000,
      deduplicated: false,
    });
  });

  it('commande de caisse: AUCUN marqueur first_guest_order (temoin negatif)', async () => {
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    expect(response.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(mockAdminRpc).not.toHaveBeenCalledWith(
      'claim_activation_event',
      expect.objectContaining({ p_event_key: 'first_guest_order' }),
    );
  });

  it('destocks the order when the plan grants inventory', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(1);

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    const { status } = await parseResponse(response);

    expect(status).toBe(200);
    await vi.waitFor(() => {
      expect(mockDestockOrder).toHaveBeenCalledWith('order-pos-1', 'tenant-abc', 'user-1');
      expect(vi.mocked(checkAndNotifyLowStock)).toHaveBeenCalledWith('tenant-abc');
    });
  });

  it('la notification du personnel porte le nombre d articles et AUCUN montant (lot 2, C.6)', async () => {
    mockNotificationInsert.mockClear();

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    expect((await parseResponse(response)).status).toBe(200);

    await vi.waitFor(() => expect(mockNotificationInsert).toHaveBeenCalled());
    const ligne = mockNotificationInsert.mock.calls[0]![0];
    expect(ligne.body).toBe('1 article');
    expect(String(ligne.body)).not.toMatch(/XAF|FCFA|\d\s*\d{3}/);
    // Temoin: le titre de la ligne reste celui de la table.
    expect(ligne.title).toBe('Nouvelle commande POS - Table 5');
  });

  it('does NOT destock when the plan lacks inventory', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(false);

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    const { status } = await parseResponse(response);

    expect(status).toBe(200);
    expect(mockDestockOrder).not.toHaveBeenCalled();
  });

  it('keeps the order successful and reports to Sentry when destock fails', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockRejectedValue(new Error('destock RPC boom'));

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    const { status, body } = await parseResponse(response);

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    await vi.waitFor(() => {
      expect(vi.mocked(Sentry.captureException)).toHaveBeenCalledWith(
        expect.any(Error),
        // `channel` tells the two order channels apart when triaging in Sentry.
        expect.objectContaining({ tags: { area: 'inventory-destock', channel: 'pos' } }),
      );
    });
  });

  /**
   * L'UPDATE d'encaissement de `applyPosPayment` porte DEUX filtres qui ne
   * sont pas decoratifs, et aucun test ne les observait:
   *
   *   - `payment_status = 'pending'` rend l'appel idempotent: un double-clic ou
   *     un rejeu reseau sur une commande deja payee ne doit pas re-tamponner
   *     `paid_at` ni ecraser le pourboire enregistre;
   *   - `status <> 'cancelled'` empeche d'encaisser une commande ANNULEE. Une
   *     commande annulee garde `payment_status = 'pending'`, donc le premier
   *     filtre ne la couvre PAS. Sans le second, la caisse reglait une commande
   *     annulee, inscrivait un tender dans `payments` et comptait le montant en
   *     recette.
   *
   * Ce test les epingle par les ARGUMENTS passes a la chaine, et non par le
   * resultat: la chaine simulee n'est pas une promesse, si bien qu'un test
   * ecrit sur la valeur de retour passerait a vide - c'est exactement pour ca
   * que cette garde etait restee sans couverture.
   */
  it('encaisse en portant les deux gardes: idempotence ET commande non annulee', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));
    const { status } = await parseResponse(response);

    expect(status).toBe(200);

    // Temoin: sans ce premier `expect`, un UPDATE qui ne partirait plus du tout
    // ferait passer les deux suivants pour de bonnes raisons apparentes.
    expect(ordersChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ payment_method: 'cash', payment_status: 'paid' }),
    );
    expect(ordersChain.eq).toHaveBeenCalledWith('payment_status', 'pending');
    expect(ordersChain.neq).toHaveBeenCalledWith('status', 'cancelled');
  });

  /**
   * Decision du proprietaire (2026-11-09): le serveur prend les commandes a la
   * caisse (`orders.take`) mais n'encaisse pas (`orders.pay`). Avant, ce droit
   * suffisait pour creer la commande ET l'inscrire payee dans `payments`.
   */
  describe('table rattachee au serveur (decision du 14/11/2026)', () => {
    afterEach(() => {
      asPostes(['cashier']);
      ordersChain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    });

    const placeOn = (tableId: string | null) => {
      ordersChain.maybeSingle = vi.fn().mockResolvedValue({
        data: tableId ? { table_id: tableId } : null,
        error: null,
      });
    };

    it('a waiter dine-in ticket assigns the table to that waiter', async () => {
      asPostes(['waiter']);
      placeOn('tb-5');
      const { POST } = await import('@/app/api/orders/pos/route');

      const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));

      expect(status).toBe(200);
      expect(mockAssignIfFree).toHaveBeenCalledWith('tenant-abc', 'tb-5', 'server-1');
    });

    // Audit des offres 2026-11-20: l'assignation des serveurs est vendue a
    // partir de Pro. Sur Starter il n'y a pas d'ecran Service pour l'afficher,
    // et la base refuse la ligne.
    it('a waiter dine-in ticket on Starter does not assign the table', async () => {
      const ligne = { ...(mockTenantRow.data as MockTenantRow) };
      mockTenantRow.data = {
        ...ligne,
        subscription_plan: 'starter',
        subscription_status: 'active',
      };
      try {
        asPostes(['waiter']);
        placeOn('tb-5');
        const { POST } = await import('@/app/api/orders/pos/route');

        const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));

        expect(status).toBe(200);
        expect(mockAssignIfFree).not.toHaveBeenCalled();
      } finally {
        mockTenantRow.data = ligne;
      }
    });

    it('a cashier + waiter (cumul) dine-in ticket assigns the table', async () => {
      asPostes(['cashier', 'waiter']);
      placeOn('tb-5');
      const { POST } = await import('@/app/api/orders/pos/route');

      const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));

      expect(status).toBe(200);
      expect(mockAssignIfFree).toHaveBeenCalledWith('tenant-abc', 'tb-5', 'server-1');
    });

    it('a cashier ticket does not touch assignments', async () => {
      placeOn('tb-5');
      const { POST } = await import('@/app/api/orders/pos/route');

      await POST(createMockRequest(validPosBody()));

      expect(mockAssignIfFree).not.toHaveBeenCalled();
    });

    it('a waiter takeaway ticket does not touch assignments', async () => {
      asPostes(['waiter']);
      placeOn('tb-5');
      const { POST } = await import('@/app/api/orders/pos/route');

      await POST(
        createMockRequest({ ...validPosBody(), service_type: 'takeaway', table_number: undefined }),
      );

      expect(mockAssignIfFree).not.toHaveBeenCalled();
    });

    it('an assignment failure never fails the order', async () => {
      asPostes(['waiter']);
      placeOn('tb-5');
      mockAssignIfFree.mockRejectedValueOnce(new Error('db down'));
      const { POST } = await import('@/app/api/orders/pos/route');

      const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));

      expect(status).toBe(200);
    });
  });

  describe('argent a la caisse', () => {
    afterEach(() => {
      asPostes(['cashier']);
    });

    it('refuse un encaissement du serveur, sans rien creer', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));
      const { status } = await parseResponse(response);

      expect(status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
      expect(ordersChain.update).not.toHaveBeenCalled();
    });

    it('refuse un pourboire du serveur', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), tip_amount: 500 }));

      expect(response.status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('refuse un coupon du serveur: une remise est un geste d argent', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), coupon_code: 'PROMO10' }));

      expect(response.status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('laisse le serveur envoyer une commande impayee en cuisine', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest(validPosBody()));

      expect(response.status).toBe(200);
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
      expect(ordersChain.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ payment_status: 'paid' }),
      );
    });

    it('laisse le caissier encaisser', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));

      expect(response.status).toBe(200);
      expect(ordersChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ payment_status: 'paid' }),
      );
    });
  });

  // Audit caisse 2026-11-15.
  describe('audit caisse', () => {
    afterEach(() => {
      mockTableRow.data = { id: 'table-5' };
    });

    it("n'imprime pas une table inconnue, mais garde la vente et le numero en note", async () => {
      // Refuser aurait fait perdre pour de bon une vente mise en file hors
      // ligne avant la suppression de la table (un 400 est definitif).
      mockTableRow.data = null;
      const { POST } = await import('@/app/api/orders/pos/route');
      const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));

      expect(status).toBe(200);
      expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
        expect.objectContaining({ tableNumber: undefined, notes: 'Table 5' }),
      );
    });

    it('garde la table connue sur le ticket (temoin)', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      await POST(createMockRequest(validPosBody()));

      expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
        expect.objectContaining({ tableNumber: '5' }),
      );
    });

    it('refuse un moyen de paiement hors liste AVANT de creer la commande', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(
        createMockRequest({ ...validPosBody(), payment_method: 'mobile_money' }),
      );

      expect(response.status).toBe(400);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('compte la limite de debit par caissier, pas par adresse IP', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      await POST(createMockRequest(validPosBody()));

      expect(mockRateLimitCheck).toHaveBeenCalledWith('pos:tenant-abc:user-1');
    });

    it('repond 503 quand le paiement n a pas pu etre enregistre: la file hors ligne reessaie', async () => {
      // Rien n'a bascule et la commande n'est toujours pas payee.
      ordersChain.maybeSingle = vi
        .fn()
        .mockResolvedValue({ data: { payment_status: 'pending', status: 'pending' }, error: null });
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));

      expect(response.status).toBe(503);
      // La commande existe deja: le rejeu la retrouvera (dedoublonnee).
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
    });

    it('commande annulee: rien a encaisser, reponse finale paid:false', async () => {
      ordersChain.maybeSingle = vi.fn().mockResolvedValue({
        data: { payment_status: 'pending', status: 'cancelled' },
        error: null,
      });
      const { POST } = await import('@/app/api/orders/pos/route');
      const { status, body } = await parseResponse(
        await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' })),
      );

      expect(status).toBe(200);
      expect(body.paid).toBe(false);
    });

    it('envoie toujours en cuisine: un ancien statut delivered est ramene a pending', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      await POST(createMockRequest({ ...validPosBody(), status: 'delivered' }));

      expect(ordersChain.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: 'delivered' }),
      );
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
    });
  });
});

// --- Test Suite - coupure du restaurant -----------------------
/**
 * Cette route n'a longtemps porte AUCUNE coupure. Elle lisait bien
 * `subscription_status`, mais seulement pour choisir les fonctionnalites du
 * plan - et un restaurant gele retombe sur `starter`, dont `canAccessPOS` vaut
 * `true`. Un restaurant gele, suspendu ou desactive encaissait donc
 * normalement, alors que le canal convive etait coupe depuis F6/CTR7-1. Le
 * verrou du middleware ne pouvait pas rattraper ca: il ne garde que les PAGES.
 */
describe('POST /api/orders/pos - coupure du restaurant', () => {
  const ligneServante = { ...(mockTenantRow.data as MockTenantRow) };

  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantRow.data = { ...ligneServante };
    mockRateLimitCheck.mockResolvedValue({ success: true });
    asPostes(['cashier']);
    mockFindByClientRequestId.mockResolvedValue(null);
    // State read back after the payment UPDATE (the mocked UPDATE flips no row):
    // already paid, so a payment reads as booked unless a test says otherwise.
    ordersChain.maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: { payment_status: 'paid', status: 'pending' }, error: null });
    mockFetchMenuItems.mockResolvedValue({
      data: [
        {
          id: MENU_ITEM_ID,
          name: 'Pizza',
          name_en: null,
          price: 5000,
          is_available: true,
          category_id: 'cat-1',
        },
      ],
      error: null,
    });
    mockValidateOrderItems.mockResolvedValue({
      validatedTotal: 10000,
      verifiedPrices: new Map(),
      itemCategoryMap: new Map(),
    });
    mockDeterminePreparationZone.mockResolvedValue({
      orderZone: 'kitchen',
      categoryZoneMap: new Map(),
    });
    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      discountAmount: 0,
      total: 10000,
    });
    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-pos-1',
      orderNumber: 'POS-001',
      total: 10000,
      deduplicated: false,
    });
  });

  afterEach(() => {
    mockTenantRow.data = { ...ligneServante };
  });

  const casCoupes: [string, Partial<typeof ligneServante>][] = [
    ['gele', { subscription_status: 'frozen' }],
    ['resilie', { subscription_status: 'cancelled' }],
    ['suspendu par le super-admin', { suspended_at: '2026-11-01T00:00:00Z' }],
    ['desactive', { is_active: false }],
  ];

  it.each(casCoupes)(
    'refuse en 403 et ne cree AUCUNE commande quand le restaurant est %s',
    async (_cas, etat) => {
      mockTenantRow.data = { ...ligneServante, ...etat };

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest(validPosBody()));
      const { status } = await parseResponse(response);

      expect(status).toBe(403);
      // Le coeur du constat: pas de commande, donc pas de `payment_status: paid`,
      // pas de ligne dans `payments`, pas de session de table soldee.
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
      expect(mockDestockOrder).not.toHaveBeenCalled();
    },
  );

  it("refuse AVANT le rejeu hors ligne: une file d'attente ne peut pas encaisser apres le gel", async () => {
    // LE PLACEMENT EST LA MOITIE DU CORRECTIF. Le chemin `client_request_id`
    // rappelle `applyPosPayment` (donc le passage a `paid`) AVANT la lecture
    // de configuration du restaurant. Une coupure posee la-bas laisserait une
    // tablette hors ligne encaisser toute sa file apres le gel.
    mockTenantRow.data = { ...ligneServante, subscription_status: 'frozen' };
    mockFindByClientRequestId.mockResolvedValue({
      orderId: 'order-deja-la',
      orderNumber: 'POS-000',
      total: 10000,
    });

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'cash',
        client_request_id: '22222222-2222-4222-a222-222222222222',
      }),
    );
    const { status } = await parseResponse(response);

    expect(status).toBe(403);
    // La preuve que la coupure est en amont: le chemin d'idempotence n'est
    // meme pas consulte.
    expect(mockFindByClientRequestId).not.toHaveBeenCalled();
  });

  it.each([['trial'], ['past_due']])(
    'laisse encaisser un restaurant en statut %s',
    async (statut) => {
      // `past_due` doit rester servant: la relance Stripe est en cours et le
      // cron de gel le borne. Couper ici couperait un client qui va payer.
      mockTenantRow.data = { ...ligneServante, subscription_status: statut };

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest(validPosBody()));
      const { status } = await parseResponse(response);

      expect(status).toBe(200);
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
    },
  );

  it('repond 404 quand le restaurant est introuvable ou supprime', async () => {
    mockTenantRow.data = null;

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));
    const { status } = await parseResponse(response);

    expect(status).toBe(404);
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  // Constat E (audit pourboires 2026-11-20). La garde de plan est neutralisee
  // dans ce fichier (simulee ailleurs); ici on branche la VRAIE garde pour
  // verifier, au niveau de la route, que Starter refuse un pourboire.
  describe('pourboire a la caisse selon le plan', () => {
    afterEach(async () => {
      if (mockTenantRow.data) mockTenantRow.data.subscription_plan = 'business';
      // vi.clearAllMocks() garde l'implementation: sans ce reset, la vraie
      // garde resterait branchee pour tout test ajoute apres ce bloc.
      const mod = await import('@/services/plan-enforcement.service');
      vi.mocked(mod.assertOrderFeaturesAllowed).mockReset();
    });

    async function withRealPlanGate() {
      const actual = await vi.importActual<typeof import('@/services/plan-enforcement.service')>(
        '@/services/plan-enforcement.service',
      );
      const mod = await import('@/services/plan-enforcement.service');
      vi.mocked(mod.assertOrderFeaturesAllowed).mockImplementation(
        actual.assertOrderFeaturesAllowed,
      );
    }

    it('Starter: un ticket avec pourboire est refuse (401) et rien n est cree', async () => {
      await withRealPlanGate();
      if (mockTenantRow.data) mockTenantRow.data.subscription_plan = 'starter';
      const { POST } = await import('@/app/api/orders/pos/route');
      const res = await POST(createMockRequest({ ...validPosBody(), tip_amount: 500 }));
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('Les pourboires ne sont pas inclus dans votre plan.');
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('Pro: le meme ticket avec pourboire passe', async () => {
      await withRealPlanGate();
      if (mockTenantRow.data) mockTenantRow.data.subscription_plan = 'pro';
      const { POST } = await import('@/app/api/orders/pos/route');
      const res = await POST(createMockRequest({ ...validPosBody(), tip_amount: 500 }));
      expect(res.status).toBe(200);
    });
  });
});

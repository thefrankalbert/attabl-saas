import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { NextResponse } from 'next/server';
import { canAccessFeature } from '@/lib/plans/features';
import { checkAndNotifyLowStock } from '@/services/notification.service';
import * as Sentry from '@sentry/nextjs';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';
import { classifyStatus } from '@/lib/offline/outbox-replay';
import { ServiceError } from '@/services/errors';

// --- Mock external dependencies --------------------------------
// after() runs its callback inline, sauf si un test demande de le differer
// (`afterDiffere.actif`): les callbacks sont alors mis en file, comme Vercel les
// execute APRES la reponse. NextResponse kept real.
const afterDiffere = vi.hoisted(() => ({
  actif: false,
  file: [] as Array<() => unknown>,
}));
vi.mock('next/server', async (importActual) => {
  const actual = await importActual<typeof import('next/server')>();
  return {
    ...actual,
    after: (cb: () => unknown) => {
      if (afterDiffere.actif) afterDiffere.file.push(cb);
      else void cb();
    },
  };
});

// table-token.ts (via dine-in-table) est reserve au serveur.
vi.mock('server-only', () => ({}));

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
class MockAuthError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 401, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const mockGetAuthUser = vi.fn();
const twoMemberships = {
  from: () => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      limit: async () => ({ data: [{ tenant_id: 'a' }, { tenant_id: 'b' }], error: null }),
    };
    return query;
  },
};
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserWithTenant: () => mockGetAuthUser(),
  // Lu seulement quand la requete ne dit pas son restaurant.
  getAuthenticatedUser: async () => ({ user: { id: 'u1' }, supabase: twoMemberships }),
  AuthError: MockAuthError,
  PERMISSION_DENIED_CODE: 'permission_refusee',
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
  })),
}));

const { mockValidateCoupon, mockClaimUsage, mockMemberRpc, mockRecordRedemption } = vi.hoisted(
  () => ({
    mockRecordRedemption: vi.fn(),
    mockValidateCoupon: vi.fn(),
    mockClaimUsage: vi.fn(),
    // Client Supabase DE L'EMPLOYE (lot 3 : consommation de l'autorisation).
    mockMemberRpc: vi.fn(),
  }),
);
vi.mock('@/services/coupon.service', () => ({
  createCouponService: vi.fn(() => ({
    validateCoupon: mockValidateCoupon,
    claimUsage: mockClaimUsage,
    unclaimUsage: vi.fn(),
    recordRedemption: mockRecordRedemption,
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
    supabase: { rpc: mockMemberRpc },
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

// record_tender: l'encaissement de la caisse, en UNE transaction en base
// (lot commandes 3.2). Defaut: le solde est encaisse, commande soldee.
const mockRpc = vi.fn();
const PAID = { data: { inserted: true, payment_status: 'paid' }, error: null };

// Active table '5' of the restaurant; set data to null for an unknown table.
const mockTableRow: { data: { id: string } | null; error: null } = {
  data: { id: 'table-5' },
  error: null,
};

// Controle C4: simule une lecture admin_users en echec (base indisponible).
const adminUsersRead = { fails: false };

// Panne ciblee: la Nieme lecture de `tenants` echoue (1 = verrou, 2 = configuration).
const tenantsReads = { failAt: 0, count: 0 };

const mockAdminRpc = vi.fn<(...args: unknown[]) => Promise<{ data: boolean; error: null }>>(() =>
  Promise.resolve({ data: true, error: null }),
);

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    // record_tender -> mockRpc (encaissement); le reste (marqueur
    // claim_activation_event) -> mockAdminRpc.
    rpc: (name: string, ...rest: unknown[]) =>
      name === 'record_tender' ? mockRpc(name, ...rest) : mockAdminRpc(name, ...rest),
    from: vi.fn((table: string) => {
      if (table === 'admin_users') {
        return makeChain(
          adminUsersRead.fails
            ? { data: null, error: { message: 'base indisponible' } }
            : mockAdminUserRow,
        );
      }
      if (table === 'tenants') {
        tenantsReads.count += 1;
        if (tenantsReads.failAt && tenantsReads.count === tenantsReads.failAt) {
          return makeChain({ data: null, error: { code: '08006', message: 'panne' } });
        }
        return makeChain(mockTenantRow);
      }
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
    headers: {
      'Content-Type': 'application/json',
      origin: 'http://localhost',
      // Pose par le proxy: la page de caisse dit toujours son restaurant.
      'x-tenant-slug-hint': 'demo',
    },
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
  afterEach(() => {
    afterDiffere.actif = false;
    afterDiffere.file.length = 0;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    mockRpc.mockResolvedValue(PAID);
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

  // La notification de cloche et l'enregistrement du coupon n'ont pas a retarder
  // ni a faire echouer la vente: ils partent par after(), apres la reponse
  // (sinon Vercel peut geler la fonction et perdre la promesse non attendue).
  it('notification de commande: ecrite APRES la reponse (after), pas avant', async () => {
    afterDiffere.actif = true;
    mockNotificationInsert.mockClear();

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest(validPosBody()));

    expect((await parseResponse(response)).status).toBe(200);
    expect(mockNotificationInsert).not.toHaveBeenCalled();
    for (const tache of afterDiffere.file) await tache();
    expect(mockNotificationInsert).toHaveBeenCalledTimes(1);
  });

  it('coupon: recordRedemption part APRES la reponse (after), reponse inchangee', async () => {
    afterDiffere.actif = true;
    mockValidateCoupon.mockResolvedValueOnce({
      valid: true,
      discountAmount: 100,
      coupon: { id: 'cpn-1' },
    });
    mockClaimUsage.mockResolvedValueOnce(true);
    mockMemberRpc.mockResolvedValueOnce({ data: null, error: null });
    mockRecordRedemption.mockClear();

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({
        ...validPosBody(),
        coupon_code: 'PROMO10',
        discount_autorisation: '77777777-7777-4777-a777-777777777777',
      }),
    );

    const { status, body } = await parseResponse(response);
    expect(status).toBe(200);
    expect(body.orderId).toBe('order-pos-1');
    expect(mockRecordRedemption).not.toHaveBeenCalled();
    for (const tache of afterDiffere.file) await tache();
    expect(mockRecordRedemption).toHaveBeenCalledWith(
      expect.objectContaining({
        couponId: 'cpn-1',
        orderId: 'order-pos-1',
        tenantId: 'tenant-abc',
      }),
    );
  });

  it('temoin: sans coupon, aucun recordRedemption', async () => {
    mockRecordRedemption.mockClear();
    const { POST } = await import('@/app/api/orders/pos/route');
    await POST(createMockRequest(validPosBody()));
    expect(mockRecordRedemption).not.toHaveBeenCalled();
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
   * Lot commandes (3.2): la caisse encaisse le SOLDE par record_tender, qui
   * verrouille la commande, refuse une commande annulee ou offerte, ecrit la
   * ligne au registre, le statut et libere la table dans une seule
   * transaction (prouve par pgTAP, lot_commandes_encaissement.test.sql). Ici:
   * la route lui delegue tout, nomme l'auteur, et n'ecrit rien elle-meme.
   */
  it('encaisse le solde par record_tender, au nom du caissier, sans ecriture directe', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);

    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));
    const { status, body } = await parseResponse(response);

    expect(status).toBe(200);
    expect(body.paid).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith('record_tender', {
      p_order_id: 'order-pos-1',
      p_tenant_id: 'tenant-abc',
      p_amount: null,
      p_method: 'cash',
      p_client_request_id: null,
      p_created_by: 'server-1',
      p_require_pending: true,
      p_tip_ajout: 0,
      p_reference: null,
    });
    // Sans somme remise, la cle ne part pas (la fonction SQL prend alors NULL).
    expect(mockRpc.mock.calls[0][1]).not.toHaveProperty('p_cash_tendered');
    expect(ordersChain.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ payment_status: 'paid' }),
    );
  });

  it('vente especes: la somme remise part a record_tender ; en carte, jamais', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);
    const { POST } = await import('@/app/api/orders/pos/route');
    await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'cash',
        cash_tendered_minor: 1000000,
      }),
    );
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_method: 'cash', p_cash_tendered: 1000000 }),
    );
    mockRpc.mockClear();
    await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'card',
        cash_tendered_minor: 1000000,
      }),
    );
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_method: 'card' }),
    );
    expect(mockRpc.mock.calls[0][1]).not.toHaveProperty('p_cash_tendered');
  });

  // Ordre 2026-12-05 : en mobile money, la reference de la transaction est
  // obligatoire. Sans elle (vente en file hors ligne d'avant le deploiement),
  // la vente n'est pas perdue : commande creee NON payee, raison renvoyee,
  // aucun encaissement tente.
  it('mobile money sans reference: vente gardee non payee, raison claire, aucun encaissement', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'wave' }));
    const { status, body } = await parseResponse(response);
    expect(status).toBe(200);
    expect(body.paid).toBe(false);
    expect(body.paymentErrorCode).toBe('reference_missing');
    expect(body).not.toHaveProperty('paymentError');
    expect(mockCreateOrderWithItems).toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalledWith('record_tender', expect.anything());
  });

  // Decision du proprietaire du 2026-12-12 : la carte ne demande aucune
  // reference saisie a la main. Une reference envoyee quand meme ne part pas.
  it('carte sans reference: encaissee, aucune reference transmise', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'card',
        payment_reference: 'TPE-0001',
      }),
    );
    const { status, body } = await parseResponse(response);
    expect(status).toBe(200);
    expect(body).not.toHaveProperty('paymentErrorCode');
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_method: 'card', p_reference: null }),
    );
  });

  it('reference sans moyen de paiement: refusee, aucune commande creee', async () => {
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({ ...validPosBody(), payment_reference: 'MP-2412' }),
    );
    expect(response.status).toBe(400);
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('Moov Money avec reference: la reference nettoyee part a record_tender', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'moov_money',
        payment_reference: '  MOOV.2412/05  ',
      }),
    );
    expect(response.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_method: 'moov_money', p_reference: 'MOOV.2412/05' }),
    );
  });

  it('reference deja servie: la vente part en cuisine non payee et la caisse dit pourquoi', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(0);
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: '23505', hint: 'reference_deja_utilisee', message: 'doublon' },
    });
    const { POST } = await import('@/app/api/orders/pos/route');
    const response = await POST(
      createMockRequest({
        ...validPosBody(),
        payment_method: 'wave',
        payment_reference: 'MP-1234',
      }),
    );
    const { status, body } = await parseResponse(response);
    expect(status).toBe(200);
    expect(body.paid).toBe(false);
    expect(body.paymentErrorCode).toBe('reference_used');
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

    // Lot 3 (F.4) : le serveur encaisse le mobile money declare, jamais les
    // especes ni la carte.
    it('laisse le serveur encaisser en Orange Money', async () => {
      asPostes(['waiter']);
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(
        createMockRequest({
          ...validPosBody(),
          payment_method: 'orange_money',
          payment_reference: 'OM-2412',
        }),
      );
      expect(response.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith('record_tender', expect.anything());
    });

    it('refuse la carte au serveur', async () => {
      asPostes(['waiter']);
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'card' }));
      expect(response.status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('refuse un encaissement du chef (aucun droit), sans rien creer', async () => {
      asPostes(['chef']);
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'wave' }));
      expect(response.status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('refuse un encaissement du serveur, sans rien creer', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));
      const { status } = await parseResponse(response);

      expect(status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('refuse un pourboire du serveur', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), tip_amount: 500 }));

      expect(response.status).toBe(403);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('refuse un coupon du serveur sans la validation d un responsable', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), coupon_code: 'PROMO10' }));

      // 422 et non 403 : la file hors ligne rejoue un 403, pas un 422.
      expect(response.status).toBe(422);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
      expect(mockMemberRpc).not.toHaveBeenCalled();
    });

    // Lot 3 : coupon d'un poste borne. L'autorisation est consommee avec le
    // client DE L'EMPLOYE, pour CE coupon, AVANT la reservation du coupon.
    it('coupon du caissier avec autorisation : consommee avant la reservation', async () => {
      const AUT = '77777777-7777-4777-a777-777777777777';
      mockValidateCoupon.mockResolvedValueOnce({
        valid: true,
        discountAmount: 100,
        coupon: { id: 'cpn-1' },
      });
      mockClaimUsage.mockResolvedValueOnce(true);
      mockMemberRpc.mockResolvedValueOnce({ data: null, error: null });
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(
        createMockRequest({
          ...validPosBody(),
          coupon_code: 'PROMO10',
          discount_autorisation: AUT,
        }),
      );
      expect(response.status).toBe(200);
      expect(mockMemberRpc).toHaveBeenCalledWith(
        'utiliser_autorisation',
        expect.objectContaining({ p_autorisation: AUT, p_acte: 'discount', p_coupon_id: 'cpn-1' }),
      );
      expect(mockMemberRpc.mock.invocationCallOrder[0]).toBeLessThan(
        mockClaimUsage.mock.invocationCallOrder[0],
      );
    });

    it('coupon du caissier avec une autorisation refusee : 422 definitif, coupon non reserve', async () => {
      mockValidateCoupon.mockResolvedValueOnce({
        valid: true,
        discountAmount: 100,
        coupon: { id: 'cpn-1' },
      });
      mockMemberRpc.mockResolvedValueOnce({
        data: null,
        error: { code: '42501', hint: 'autorisation_invalide' },
      });
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(
        createMockRequest({
          ...validPosBody(),
          coupon_code: 'PROMO10',
          discount_autorisation: '77777777-7777-4777-a777-777777777777',
        }),
      );
      expect(response.status).toBe(422);
      expect(classifyStatus(response.status, '/api/orders/pos')).toBe('permanent');
      expect(mockClaimUsage).not.toHaveBeenCalled();
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('coupon du caissier, base en panne a la consommation: 503 sans marque, coupon non reserve', async () => {
      mockValidateCoupon.mockResolvedValueOnce({
        valid: true,
        discountAmount: 100,
        coupon: { id: 'cpn-1' },
      });
      mockMemberRpc.mockResolvedValueOnce({
        data: null,
        error: { code: '08006', message: 'panne' },
      });
      const { POST } = await import('@/app/api/orders/pos/route');
      const { status, body } = await parseResponse(
        await POST(
          createMockRequest({
            ...validPosBody(),
            coupon_code: 'PROMO10',
            discount_autorisation: '77777777-7777-4777-a777-777777777777',
          }),
        ),
      );
      expect(status).toBe(503);
      expect(body.definitif).toBeUndefined();
      expect(classifyStatus(status, '/api/orders/pos')).not.toBe('permanent');
      expect(mockClaimUsage).not.toHaveBeenCalled();
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    });

    it('laisse le serveur envoyer une commande impayee en cuisine', async () => {
      asPostes(['waiter']);

      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest(validPosBody()));

      expect(response.status).toBe(200);
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
      expect(mockRpc).not.toHaveBeenCalledWith('record_tender', expect.anything());
    });

    it('laisse le caissier encaisser', async () => {
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));

      expect(response.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith('record_tender', expect.anything());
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
      // Panne de la base: la transaction est annulee, rien n'est encaisse.
      mockRpc.mockResolvedValue({ data: null, error: { code: '08006', message: 'down' } });
      const { POST } = await import('@/app/api/orders/pos/route');
      const response = await POST(createMockRequest({ ...validPosBody(), payment_method: 'cash' }));

      expect(response.status).toBe(503);
      // La commande existe deja: le rejeu la retrouvera (dedoublonnee).
      expect(mockCreateOrderWithItems).toHaveBeenCalled();
    });

    it('commande annulee: rien a encaisser, reponse finale paid:false', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { code: '22023', hint: 'commande_annulee', message: 'annulee' },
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
      const { status, body } = await parseResponse(response);

      expect(status).toBe(403);
      // M2 (audit 2026-12-18): refus metier marque, la caisse l'affiche au
      // lieu de mettre la vente en file "en attente d'envoi".
      expect(body).toMatchObject({ definitif: true });
      expect(String(body.error)).toContain("n'est pas enregistrée");
      // Gel ou resiliation: le caissier lit que c'est l'abonnement.
      if (etat.subscription_status) expect(String(body.error)).toContain('abonnement');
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
      const corps = await res.json();
      expect(corps.error).toBe('Les pourboires ne sont pas inclus dans votre offre.');
      expect(corps.definitif).toBe(true);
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

// Revue de securite du lot commandes: un rejeu de la caisse ne doit jamais
// creer un second versement ni solder une commande commencee ailleurs.
describe('POST /api/orders/pos - rejeu de l encaissement', () => {
  const KEY = '44444444-4444-4444-a444-444444444444';
  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    asPostes(['cashier']);
    mockFindByClientRequestId.mockResolvedValue({
      orderId: 'order-pos-1',
      orderNumber: 'POS-001',
      total: 10000,
    });
  });

  it('le rejeu passe la cle de la vente a record_tender (une seule ligne en base)', async () => {
    mockRpc.mockResolvedValue({ data: { inserted: false, payment_status: 'paid' }, error: null });
    const { POST } = await import('@/app/api/orders/pos/route');
    const res = await POST(
      createMockRequest({ ...validPosBody(), payment_method: 'cash', client_request_id: KEY }),
    );
    const { status, body } = await parseResponse(res);
    expect(status).toBe(200);
    expect(body.paid).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_client_request_id: KEY, p_require_pending: true }),
    );
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('temoin negatif: commande deja payee en partie ailleurs -> paid:false, rien d encaisse', async () => {
    mockRpc.mockResolvedValue({
      data: { inserted: false, payment_status: 'partial' },
      error: null,
    });
    const { POST } = await import('@/app/api/orders/pos/route');
    const res = await POST(
      createMockRequest({ ...validPosBody(), payment_method: 'cash', client_request_id: KEY }),
    );
    const { status, body } = await parseResponse(res);
    expect(status).toBe(200);
    expect(body.paid).toBe(false);
  });
});

describe('POST /api/orders/pos - vente renvoyee depuis les operations non envoyees', () => {
  const KEY = '55555555-5555-4555-a555-555555555555';
  const deferred = (served: boolean) => ({ sold_at: Date.UTC(2026, 11, 24, 20, 15), served });
  const send = async (over: object) => {
    const { POST } = await import('@/app/api/orders/pos/route');
    return parseResponse(
      await POST(
        createMockRequest({
          ...validPosBody(),
          notes: 'sans sel',
          payment_method: 'cash',
          client_request_id: KEY,
          ...over,
        }),
      ),
    );
  };
  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    asPostes(['cashier']);
    mockFindByClientRequestId.mockResolvedValue(null);
    mockRpc.mockResolvedValue(PAID);
  });

  it('deja servie : note en tete, hors de la table actuelle, marquee servie', async () => {
    expect((await send({ deferred: deferred(true) })).status).toBe(200);
    const input = mockCreateOrderWithItems.mock.calls[0][0];
    expect(input.notes).toBe(
      'DÉJÀ SERVIE, NE PAS PRÉPARER. Vente du 24/12 à 20:15, envoyée plus tard - Table 5 - sans sel',
    );
    expect(input.tableNumber).toBeUndefined();
    expect(ordersChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delivered', served_at: expect.any(String) }),
    );
    expect(ordersChain.eq).toHaveBeenCalledWith('tenant_id', 'tenant-abc');
  });

  it('deja servie : personne n est prevenu, et un second renvoi la sort encore de la cuisine', async () => {
    await send({ deferred: deferred(true) });
    expect(mockNotificationInsert).not.toHaveBeenCalled();
    vi.mocked(ordersChain.update as () => unknown).mockClear();
    mockFindByClientRequestId.mockResolvedValue({ orderId: 'o1', orderNumber: 'P1', total: 100 });
    await send({ deferred: deferred(true) });
    expect(ordersChain.update).toHaveBeenCalledOnce();
  });

  it('pas encore servie : part en cuisine, sur sa table, avec son heure', async () => {
    await send({ deferred: deferred(false) });
    const input = mockCreateOrderWithItems.mock.calls[0][0];
    expect(input.notes).toBe('Vente du 24/12 à 20:15, envoyée plus tard - sans sel');
    expect(input.tableNumber).toBe('5');
    expect(ordersChain.update).not.toHaveBeenCalled();
  });

  it('vente d un collegue : son nom est dans la note', async () => {
    const row = mockAdminUserRow.data as Record<string, unknown>;
    row.full_name = 'Awa Traore';
    const sold_by = '9b2f6c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
    try {
      await send({ deferred: { ...deferred(false), sold_by } });
    } finally {
      delete row.full_name;
    }
    expect(mockCreateOrderWithItems.mock.calls[0][0].notes).toBe(
      'Vente du 24/12 à 20:15, envoyée plus tard, faite par Awa Traore - sans sel',
    );
  });

  it('temoin : une vente normale garde sa note et sa table', async () => {
    await send({});
    expect(mockCreateOrderWithItems.mock.calls[0][0]).toMatchObject({
      notes: 'sans sel',
      tableNumber: '5',
    });
    expect(ordersChain.update).not.toHaveBeenCalled();
  });

  it('prix monte : 200 avec le reste a encaisser, plus de renvoi sans fin', async () => {
    mockRpc.mockResolvedValue({
      data: { inserted: true, payment_id: 'p1', payment_status: 'partial', due: 5500, net: 5000 },
      error: null,
    });
    const { status, body } = await send({ collected_minor: 5000 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ paid: false, due: 500 });
    expect(mockRpc).toHaveBeenCalledWith(
      'record_tender',
      expect.objectContaining({ p_amount: 5000 }),
    );
  });

  it('rien recu (coupon expire) et total du : aucun paiement inscrit', async () => {
    const { status, body } = await send({ collected_minor: 0 });
    expect(status).toBe(200);
    expect(body.paid).toBe(false);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

// Controle Opus de la PR (C4 et refus non marque): seul un refus METIER porte
// `definitif`. Une base indisponible ou une session expiree restent en file.
const AUT = '77777777-7777-4777-a777-777777777777';

describe('POST /api/orders/pos - refus definitif ou a reessayer', () => {
  afterEach(() => {
    adminUsersRead.fails = false;
  });

  it('lecture admin_users en echec: 503 sans marque, rien de cree', async () => {
    adminUsersRead.fails = true;
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(await POST(createMockRequest(validPosBody())));
    expect(status).toBe(503);
    expect(body.definitif).toBeUndefined();
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('poste sans le droit de prendre une commande: 403 marque definitif', async () => {
    mockGetAuthUser.mockRejectedValueOnce(
      new MockAuthError('Permissions insuffisantes', 403, 'permission_refusee'),
    );
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(await POST(createMockRequest(validPosBody())));
    expect(status).toBe(403);
    expect(body.definitif).toBe(true);
  });

  // C5: droits fermes par une panne de lecture (levelsDegraded) -> le refus
  // d'encaissement n'est pas definitif. Temoin: memes droits lus, refus marque.
  it('droits fermes par une panne: refus d encaissement en 503 sans marque', async () => {
    asPostes(['waiter']);
    const session = await mockGetAuthUser();
    mockGetAuthUser.mockResolvedValueOnce({ ...session, levelsDegraded: true });
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(
      await POST(createMockRequest({ ...validPosBody(), payment_method: 'card' })),
    );
    expect(status).toBe(503);
    expect(body.definitif).toBeUndefined();
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('temoin: droits lus, le meme refus reste definitif', async () => {
    asPostes(['waiter']);
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(
      await POST(createMockRequest({ ...validPosBody(), payment_method: 'card' })),
    );
    expect(status).toBe(403);
    expect(body.definitif).toBe(true);
  });

  it('lecture du restaurant en panne: 503, pas un restaurant introuvable', async () => {
    const saved = mockTenantRow.data;
    mockTenantRow.data = null;
    (mockTenantRow as { error: unknown }).error = { code: '08006', message: 'panne' };
    try {
      const { POST } = await import('@/app/api/orders/pos/route');
      const { status } = await parseResponse(await POST(createMockRequest(validPosBody())));
      expect(status).toBe(503);
    } finally {
      mockTenantRow.data = saved;
      (mockTenantRow as { error: unknown }).error = null;
    }
  });

  // Le verrou (1re lecture) passe, la lecture de la configuration (2e) tombe:
  // meme regle, 503 et non "configuration introuvable" en 404.
  it('lecture de la configuration du restaurant en panne: 503 sans marque', async () => {
    tenantsReads.count = 0;
    tenantsReads.failAt = 2;
    try {
      const { POST } = await import('@/app/api/orders/pos/route');
      const { status, body } = await parseResponse(await POST(createMockRequest(validPosBody())));
      expect(status).toBe(503);
      expect(body.definitif).toBeUndefined();
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    } finally {
      tenantsReads.failAt = 0;
    }
  });

  it('lecture du coupon en panne: 503 sans marque, rien de cree', async () => {
    mockValidateCoupon.mockResolvedValueOnce({ valid: false, indisponible: true });
    mockMemberRpc.mockResolvedValue({ data: null, error: null });
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(
      await POST(
        createMockRequest({
          ...validPosBody(),
          coupon_code: 'PROMO10',
          discount_autorisation: AUT,
        }),
      ),
    );
    expect(status).toBe(503);
    expect(body.definitif).toBeUndefined();
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('temoin: coupon vraiment invalide, 400', async () => {
    mockValidateCoupon.mockResolvedValueOnce({ valid: false, error: 'Coupon expire' });
    mockMemberRpc.mockResolvedValue({ data: null, error: null });
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status } = await parseResponse(
      await POST(
        createMockRequest({
          ...validPosBody(),
          coupon_code: 'PROMO10',
          discount_autorisation: AUT,
        }),
      ),
    );
    expect(status).toBe(400);
  });

  it('reservation du coupon en panne: 500 sans marque, rien de cree', async () => {
    mockValidateCoupon.mockResolvedValueOnce({
      valid: true,
      discountAmount: 100,
      coupon: { id: 'cpn-1' },
    });
    mockClaimUsage.mockRejectedValueOnce(
      new ServiceError('Reservation du coupon indisponible', 'INTERNAL'),
    );
    mockMemberRpc.mockResolvedValue({ data: null, error: null });
    const { POST } = await import('@/app/api/orders/pos/route');
    const { status, body } = await parseResponse(
      await POST(
        createMockRequest({
          ...validPosBody(),
          coupon_code: 'PROMO10',
          discount_autorisation: AUT,
        }),
      ),
    );
    expect(status).toBe(500);
    expect(body.definitif).toBeUndefined();
    expect(classifyStatus(status, '/api/orders/pos')).not.toBe('permanent');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it.each([
    ['session expiree', new MockAuthError('Non authentifié', 401)],
    ['double verification demandee', new MockAuthError('Vérification requise', 403)],
  ])('temoin: %s reste a reessayer (aucune marque)', async (_cas, err) => {
    mockGetAuthUser.mockRejectedValueOnce(err);
    const { POST } = await import('@/app/api/orders/pos/route');
    const { body } = await parseResponse(await POST(createMockRequest(validPosBody())));
    expect(body.definitif).toBeUndefined();
  });
});

describe('POST /api/orders/pos - rejeu sans page d origine', () => {
  it('plusieurs restaurants : 409 avant toute garde, rien n est cree', async () => {
    mockGetAuthUser.mockClear();
    mockCreateOrderWithItems.mockClear();
    const { POST } = await import('@/app/api/orders/pos/route');
    const request = createMockRequest(validPosBody());
    request.headers.delete('x-tenant-slug-hint');
    const { status, body } = await parseResponse((await POST(request)) as NextResponse);
    expect(status).toBe(409);
    expect(body.code).toBe('restaurant_inconnu');
    // La garde suivante prendrait le plus ancien restaurant du compte.
    expect(mockGetAuthUser).not.toHaveBeenCalled();
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });
});

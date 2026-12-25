import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';
import type { DineInTableProblem } from '@/services/order/dine-in-table';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import type { CouponValidationResult } from '@/services/coupon.service';
import type { PricingBreakdown } from '@/types/admin.types';
import { canAccessFeature } from '@/lib/plans/features';
import { checkAndNotifyLowStock } from '@/services/notification.service';
import * as Sentry from '@sentry/nextjs';

// --- Mock external dependencies --------------------------------

// Keep the real NextResponse but make after() run its callback inline.
// after() requires a request scope at runtime; in unit tests we execute the
// scheduled work immediately (mirrors the old fire-and-forget behavior).
// `push.service` (desormais dans ce graphe d imports) declare `server-only`.
vi.mock('server-only', () => ({}));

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

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
}));

const mockHeaders = vi.fn();
vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}));

// --- Rate-limit mock -------------------------------------------
const mockRateLimitCheck = vi.fn<() => Promise<{ success: boolean }>>();
// ORDER-SPAM: compartiment distinct, applique aux seules commandes dont le
// tenant ne vient pas d'une source serveur.
const mockUntrustedRateLimitCheck = vi.fn<() => Promise<{ success: boolean }>>();
// ORDER-SPAM: garde sur la reclamation de coupon, le seul dommage irreversible.
const mockCouponClaimCheck = vi.fn<() => Promise<{ success: boolean }>>();
// D8: filets par IP (commande et code promo), la cle principale etant l'appareil.
const mockOrderIpCheck = vi.fn<() => Promise<{ success: boolean }>>();
const mockCouponClaimIpCheck = vi.fn<() => Promise<{ success: boolean }>>();
// C2: plafond par IP plus bas pour une commande sans table prouvee.
const mockUnprovenIpCheck = vi.fn<(id?: string) => Promise<{ success: boolean }>>(async () => ({
  success: true,
}));

vi.mock('@/lib/rate-limit', () => ({
  orderLimiter: { check: (...args: unknown[]) => mockRateLimitCheck(...(args as [])) },
  untrustedOrderLimiter: {
    check: (...args: unknown[]) => mockUntrustedRateLimitCheck(...(args as [])),
  },
  couponClaimLimiter: { check: (...args: unknown[]) => mockCouponClaimCheck(...(args as [])) },
  orderIpLimiter: { check: (...args: unknown[]) => mockOrderIpCheck(...(args as [])) },
  unprovenOrderIpLimiter: {
    check: (...args: unknown[]) => mockUnprovenIpCheck(...(args as [string])),
  },
  couponClaimIpLimiter: {
    check: (...args: unknown[]) => mockCouponClaimIpCheck(...(args as [])),
  },
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

// --- Order service mock ----------------------------------------
const mockValidateTenant = vi.fn<
  () => Promise<{
    id: string;
    currency: string | null;
    tax_rate: number | null;
    service_charge_rate: number | null;
    enable_tax: boolean | null;
    enable_service_charge: boolean | null;
    subscription_plan: string | null;
    subscription_status: string | null;
    trial_ends_at: string | null;
  }>
>();
const mockValidateOrderItems = vi.fn<
  () => Promise<{
    validatedTotal: number;
    verifiedPrices: Map<string, number>;
    categoryIds: string[];
    itemCategoryMap: Map<string, string>;
  }>
>();
const mockCreateOrderWithItems =
  vi.fn<() => Promise<{ orderId: string; orderNumber: string; total: number }>>();
const mockDeterminePreparationZone = vi.fn<
  () => Promise<{
    orderZone: string;
    categoryZoneMap: Map<string, string>;
  }>
>();

const mockFindOrderByClientRequestId = vi.fn<
  () => Promise<{
    orderId: string;
    orderNumber: string;
    total: number;
    awaitingValidation?: boolean;
  } | null>
>(async () => null);

vi.mock('@/services/order.service', () => ({
  createOrderService: vi.fn(() => ({
    findOrderByClientRequestId: mockFindOrderByClientRequestId,
    validateTenant: mockValidateTenant,
    validateOrderItems: mockValidateOrderItems,
    createOrderWithItems: mockCreateOrderWithItems,
    releaseStaleSessions: vi.fn(),
    determinePreparationZone: mockDeterminePreparationZone,
  })),
}));

// --- Dine-in table check (C-009) ---------------------------------
const mockCheckDineInTable = vi.fn<() => Promise<DineInTableProblem | null>>(async () => null);
vi.mock('@/services/order/dine-in-table', () => ({
  checkDineInTable: () => mockCheckDineInTable(),
}));

// --- Coupon service mock ---------------------------------------
const mockValidateCoupon =
  vi.fn<(code: string, tenantId: string, subtotal: number) => Promise<CouponValidationResult>>();
const mockClaimUsage = vi.fn<(couponId: string) => Promise<boolean>>();
const mockUnclaimUsage = vi.fn<(couponId: string) => Promise<void>>();
const mockRecordRedemption = vi.fn<(input: unknown) => Promise<void>>();

vi.mock('@/services/coupon.service', () => ({
  createCouponService: vi.fn(() => ({
    validateCoupon: mockValidateCoupon,
    claimUsage: mockClaimUsage,
    unclaimUsage: mockUnclaimUsage,
    recordRedemption: mockRecordRedemption,
  })),
}));

// --- Inventory service mock ------------------------------------
const mockDestockOrder = vi.fn<() => Promise<number>>();

vi.mock('@/services/inventory.service', () => ({
  createInventoryService: vi.fn(() => ({
    destockOrder: mockDestockOrder,
  })),
}));

// --- Notification service mock ---------------------------------
vi.mock('@/services/notification.service', () => ({
  checkAndNotifyLowStock: vi.fn().mockResolvedValue(undefined),
  notifyDestockFailed: vi.fn().mockResolvedValue(undefined),
}));

// --- Sentry mock (route.ts captures destock failures) ----------
vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
}));

// --- Pricing mock ----------------------------------------------
const mockCalculateOrderTotal =
  vi.fn<(subtotal: number, config: unknown, discount: number) => PricingBreakdown>();

vi.mock('@/lib/pricing/tax', () => ({
  calculateOrderTotal: (...args: unknown[]) =>
    mockCalculateOrderTotal(args[0] as number, args[1], args[2] as number),
}));

// --- Plan features mock ---------------------------------------
// Keep getPlanLimits real (used by the order-feature plan gate); only stub
// canAccessFeature so the auto-destock tests can drive inventory access.
vi.mock('@/lib/plans/features', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/plans/features')>()),
  canAccessFeature: vi.fn(() => false),
}));

// --- Supabase query builder mock (for tenant config fetch via admin client) ----
const mockSupabaseSingle = vi.fn();
const mockSupabaseEq = vi.fn(() => ({ single: mockSupabaseSingle }));
const mockSupabaseSelect = vi.fn(() => ({ eq: mockSupabaseEq }));

vi.mock('@/lib/supabase/server', async () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: vi.fn(() => ({
        select: mockSupabaseSelect,
      })),
    }),
  ),
}));

const mockNotificationInsert = vi.fn(() => ({
  then: vi.fn((cb: (result: { error: null }) => void) => {
    cb({ error: null });
    return { catch: vi.fn() };
  }),
}));

const mockAdminRpc = vi.fn(() => Promise.resolve({ data: true, error: null }));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    rpc: mockAdminRpc,
    from: vi.fn((table: string) => {
      if (table === 'notifications') {
        return { insert: mockNotificationInsert };
      }
      if (table === 'orders') {
        // scheduleDestock relit le statut (une commande annulee ne destocke pas).
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.eq = () => chain;
        chain.maybeSingle = async () => ({ data: { status: 'pending' }, error: null });
        return chain;
      }
      return { select: mockSupabaseSelect };
    }),
  })),
}));

// --- Helpers ---------------------------------------------------

/** Build a valid order request body */
function validOrderBody() {
  return {
    items: [
      {
        id: '11111111-1111-4111-a111-111111111111',
        name: 'Pizza Margherita',
        price: 5000,
        quantity: 2,
      },
    ],
    tableNumber: '5',
    customerName: 'John',
    service_type: 'dine_in' as const,
  };
}

/** Create a mock Request with JSON body and optional headers */
function createMockRequest(body: unknown, headersInit?: Record<string, string>): Request {
  return new Request('http://localhost/api/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headersInit,
    },
    body: JSON.stringify(body),
  });
}

/** Create a mock Request that fails to parse as JSON */
function createBrokenJsonRequest(): Request {
  return new Request('http://localhost/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'NOT_JSON{{{',
  });
}

/** Extract JSON body and status from NextResponse */
async function parseResponse(
  response: NextResponse,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

// --- Test Suite ------------------------------------------------

describe('POST /api/orders', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Default: rate limit passes
    mockRateLimitCheck.mockResolvedValue({ success: true });
    mockUntrustedRateLimitCheck.mockResolvedValue({ success: true });
    mockCouponClaimCheck.mockResolvedValue({ success: true });
    mockOrderIpCheck.mockResolvedValue({ success: true });
    mockCouponClaimIpCheck.mockResolvedValue({ success: true });

    // Default: headers return x-tenant-slug
    mockHeaders.mockResolvedValue(new Headers({ 'x-tenant-slug': 'test-restaurant' }));

    // Default: tenant validation succeeds (includes config fields - single DB round-trip)
    mockValidateTenant.mockResolvedValue({
      id: 'tenant-abc',
      currency: 'XAF',
      tax_rate: 0,
      service_charge_rate: 0,
      enable_tax: false,
      enable_service_charge: false,
      subscription_plan: 'starter',
      subscription_status: 'active',
      trial_ends_at: null,
    });

    // Default: order items validation succeeds
    mockValidateOrderItems.mockResolvedValue({
      validatedTotal: 10000,
      verifiedPrices: new Map(),
      categoryIds: [],
      itemCategoryMap: new Map(),
    });
    mockDeterminePreparationZone.mockResolvedValue({
      orderZone: 'kitchen',
      categoryZoneMap: new Map(),
    });

    // Default: coupon validation (not used unless coupon_code provided)
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 0,
      coupon: undefined,
    });

    // Default: pricing calculation
    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      discountAmount: 0,
      total: 10000,
    });

    // Default: order creation succeeds
    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-123',
      orderNumber: 'CMD-20260220-001',
      total: 10000,
    });

    // Default: increment usage succeeds
    mockClaimUsage.mockResolvedValue(true);
  });

  // -- 1. Rate limited → 429 ----------------------------------

  it('should return 429 when rate limited', async () => {
    mockRateLimitCheck.mockResolvedValue({ success: false });

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(429);
    expect(body.error).toBe('rateLimited');
  });

  // -- 1b. ORDER-SPAM ----------------------------------------

  it('D8: le seuil de 20/min vise (tenant, appareil), le filet (IP, tenant) reste', async () => {
    // Une salle entiere sort par une seule IP de Wi-Fi: l'IP seule bloquait
    // la 21e commande de la minute pour tout le restaurant.
    const deviceId = '22222222-2222-4222-a222-222222222222';
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest({ ...validOrderBody(), device_id: deviceId }));

    expect(mockRateLimitCheck).toHaveBeenCalledWith(`test-restaurant:dev:${deviceId}`);
    expect(mockOrderIpCheck).toHaveBeenCalledWith('127.0.0.1:test-restaurant');
  });

  it('D8 temoin: sans identifiant d appareil, la cle retombe sur l IP', async () => {
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest(validOrderBody()));

    expect(mockRateLimitCheck).toHaveBeenCalledWith('test-restaurant:ip:127.0.0.1');
  });

  it('D8: le filet par IP refuse avant meme de lire le corps', async () => {
    mockOrderIpCheck.mockResolvedValue({ success: false });
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    expect(response.status).toBe(429);
    expect(mockRateLimitCheck).not.toHaveBeenCalled();
  });

  it('n applique PAS le compartiment serre quand le tenant vient du serveur', async () => {
    // Parcours client normal: sous-domaine ou domaine custom. Le convive ne doit
    // jamais rencontrer la limite anti-spam.
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest(validOrderBody()));

    expect(mockUntrustedRateLimitCheck).not.toHaveBeenCalled();
  });

  it('applique le compartiment serre quand le tenant ne vient que du Referer', async () => {
    // ORDER-SPAM. Sur le domaine principal le slug ne peut venir que du
    // `Referer`, forgeable hors navigateur: un script bouclait sur
    // POST /api/orders avec un Referer pointant un concurrent, et chaque requete
    // creait une VRAIE commande - son en cuisine, email, destockage, et
    // consommation irreversible du budget d'un code promo.
    mockHeaders.mockResolvedValue(new Headers({ 'x-tenant-slug-hint': 'cible' }));
    mockUntrustedRateLimitCheck.mockResolvedValue({ success: false });

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { status, body } = await parseResponse(response);

    expect(mockUntrustedRateLimitCheck).toHaveBeenCalledWith('127.0.0.1:cible');
    expect(status).toBe(429);
    expect(body.error).toBe('rateLimited');
  });

  it('la remise vient du serveur: un montant envoye par le client est ignore', async () => {
    // Le panier peut afficher une remise (PC-02), mais le prix final est toujours
    // recalcule ici avec le verdict du serveur sur le code.
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-1' },
    } as unknown as CouponValidationResult);

    const { POST } = await import('@/app/api/orders/route');
    await POST(
      createMockRequest({
        ...validOrderBody(),
        coupon_code: 'PROMO10',
        discount_amount: 999999,
        discountAmount: 999999,
        total: 1,
      }),
    );

    expect(mockCalculateOrderTotal).toHaveBeenCalled();
    expect(mockCalculateOrderTotal.mock.calls.at(-1)?.[2]).toBe(500);
  });

  it('refuse la reclamation d un code promo en rafale, AVANT claimUsage', async () => {
    // ORDER-SPAM. `claimUsage` incremente le budget du coupon et rien ne le rend
    // au restaurateur: c'est le seul dommage IRREVERSIBLE de cette route. Une
    // commande fantome s'annule en cuisine, une campagne promo videe la nuit non.
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-1' },
    } as unknown as CouponValidationResult);
    mockCouponClaimCheck.mockResolvedValue({ success: false });

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest({ ...validOrderBody(), coupon_code: 'PROMO10' }));
    const { status } = await parseResponse(response);

    expect(status).toBe(429);
    // Le point qui compte: le budget n'a PAS ete entame.
    expect(mockClaimUsage).not.toHaveBeenCalled();
    // La cle porte l'identifiant du coupon, pas le texte saisi: "PROMO10" et
    // "promo10" visent le meme quota.
    expect(mockCouponClaimCheck).toHaveBeenCalledWith('test-restaurant:coupon-1:ip:127.0.0.1');
  });

  it('D8: la reclamation de code promo vise (code, appareil), filet par IP en plus', async () => {
    const deviceId = '33333333-3333-4333-a333-333333333333';
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-1' },
    } as unknown as CouponValidationResult);

    const { POST } = await import('@/app/api/orders/route');
    await POST(
      createMockRequest({ ...validOrderBody(), coupon_code: 'PROMO10', device_id: deviceId }),
    );

    expect(mockCouponClaimCheck).toHaveBeenCalledWith(`test-restaurant:coupon-1:dev:${deviceId}`);
    expect(mockCouponClaimIpCheck).toHaveBeenCalledWith('127.0.0.1:test-restaurant:coupon-1');
    expect(mockClaimUsage).toHaveBeenCalled();
  });

  it('D8: changer de device_id ne contourne pas le filet par (IP, restaurant, code)', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-1' },
    } as unknown as CouponValidationResult);
    mockCouponClaimIpCheck.mockResolvedValue({ success: false });

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest({ ...validOrderBody(), coupon_code: 'PROMO10' }));

    expect(response.status).toBe(429);
    expect(mockClaimUsage).not.toHaveBeenCalled();
  });

  it('ne consulte pas la garde coupon quand la commande n a pas de code promo', async () => {
    // L'immense majorite des commandes. Elles ne doivent rien payer pour une
    // protection qui ne les concerne pas.
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest(validOrderBody()));

    expect(mockCouponClaimCheck).not.toHaveBeenCalled();
  });

  // -- 2. Missing tenant slug → 400 --------------------------

  it('repond 409 avec un code sans restaurant: la file hors ligne garde la commande', async () => {
    mockHeaders.mockResolvedValue(new Headers({}));

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(409);
    expect(body).toEqual({ error: 'tenantNotIdentified', code: 'restaurant_inconnu' });
  });

  // -- 3. Malformed JSON → 400 --------------------------------

  it('should return 400 when request body is malformed JSON', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const request = createBrokenJsonRequest();
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.error).toBe('invalidRequestBody');
  });

  // -- 4. Zod validation failure → 400 ------------------------

  it('should return 400 with validation details when Zod schema rejects input', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest({
      items: [
        {
          id: 'not-a-uuid',
          name: '',
          price: -5,
          quantity: 0,
        },
      ],
    });
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.error).toBe('invalidOrderData');
    expect(Array.isArray(body.details)).toBe(true);
    expect((body.details as string[]).length).toBeGreaterThan(0);
  });

  // -- 5. Tenant not found (ServiceError NOT_FOUND) → 404 ----

  it('should return 404 when tenant is not found via ServiceError', async () => {
    mockValidateTenant.mockRejectedValue(new ServiceError('Restaurant non trouvé', 'NOT_FOUND'));

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(serviceErrorToStatus('NOT_FOUND'));
    expect(status).toBe(404);
    expect(body.error).toBe('Restaurant non trouvé');
  });

  // -- 6. Invalid coupon → 400 --------------------------------

  it('should return 400 when coupon code is invalid', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: false,
      discountAmount: 0,
      error: 'Ce code a expiré',
    });

    const { POST } = await import('@/app/api/orders/route');
    const bodyWithCoupon = { ...validOrderBody(), coupon_code: 'EXPIRED10' };
    const request = createMockRequest(bodyWithCoupon);
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.error).toBe('Ce code a expiré');
  });

  // -- 7. Successful order with pricing breakdown -------------

  it('refuses a dine-in order without a real table, with a code the cart acts on (C-009)', async () => {
    mockCheckDineInTable.mockResolvedValueOnce('UNKNOWN_TABLE');

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.code).toBe('UNKNOWN_TABLE');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it.each([
    ['TABLE_TOKEN_MISSING', 'tableTokenMissing'],
    ['TABLE_TOKEN_INVALID', 'tableTokenInvalid'],
    ['TABLE_TOKEN_UNAVAILABLE', 'tableTokenUnavailable'],
  ] as Array<[DineInTableProblem, string]>)(
    'D5: %s refuse la commande sur place avec un message clair',
    async (code, message) => {
      mockCheckDineInTable.mockResolvedValueOnce(code);

      const { POST } = await import('@/app/api/orders/route');
      const response = await POST(createMockRequest(validOrderBody()));
      const { status, body } = await parseResponse(response);

      expect(status).toBe(400);
      expect(body.code).toBe(code);
      expect(body.error).toBe(message);
      expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
    },
  );

  it('constat 7: a emporter avec une table non prouvee, la table est ignoree (commande passee)', async () => {
    mockCheckDineInTable.mockResolvedValueOnce('TABLE_TOKEN_MISSING');
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(
      createMockRequest({ ...validOrderBody(), service_type: 'takeaway', tableNumber: '5' }),
    );
    expect(response.status).toBe(200);
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ tableNumber: undefined }),
    );
  });

  it('constat 7 temoin: a emporter avec une table prouvee, la table est gardee', async () => {
    mockCheckDineInTable.mockResolvedValueOnce(null);
    const { POST } = await import('@/app/api/orders/route');
    await POST(
      createMockRequest({ ...validOrderBody(), service_type: 'takeaway', tableNumber: '5' }),
    );
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ tableNumber: '5' }),
    );
  });

  it('C4: un rejeu d une commande deja creee est deduplique AVANT le controle de table', async () => {
    mockFindOrderByClientRequestId.mockResolvedValueOnce({
      orderId: 'o-dup',
      orderNumber: 'CMD-1',
      total: 10000,
    });
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(
      createMockRequest({
        ...validOrderBody(),
        client_request_id: '99999999-9999-4999-a999-999999999999',
      }),
    );
    const { status, body } = await parseResponse(response);
    expect(status).toBe(200);
    expect(body.deduplicated).toBe(true);
    expect(mockCheckDineInTable).not.toHaveBeenCalled();
  });

  it('C4 temoin: une nouvelle commande passe bien par le controle de table', async () => {
    mockCheckDineInTable.mockResolvedValueOnce('TABLE_TOKEN_INVALID');
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(
      createMockRequest({
        ...validOrderBody(),
        client_request_id: '99999999-9999-4999-a999-999999999998',
      }),
    );
    expect(response.status).toBe(400);
    expect(mockCheckDineInTable).toHaveBeenCalled();
  });

  it('D5: une reponse dedupliquee dit aussi si la commande attend un serveur', async () => {
    mockFindOrderByClientRequestId.mockResolvedValueOnce({
      orderId: 'o-dup',
      orderNumber: 'CMD-1',
      total: 10000,
      awaitingValidation: true,
    });
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(
      createMockRequest({
        ...validOrderBody(),
        client_request_id: '66666666-6666-4666-a666-666666666666',
      }),
    );
    const { body } = await parseResponse(response);
    expect(body.deduplicated).toBe(true);
    expect(body.awaitingValidation).toBe(true);
  });

  it('D5: reglage actif, la commande nait a valider', async () => {
    mockValidateTenant.mockResolvedValueOnce({
      id: 'tenant-abc',
      currency: 'XAF',
      tax_rate: 0,
      service_charge_rate: 0,
      enable_tax: false,
      enable_service_charge: false,
      qr_orders_require_validation: true,
    } as never);

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { body } = await parseResponse(response);

    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: true }),
    );
    expect(body.awaitingValidation).toBe(true);
  });

  it('D5 temoin: reglage inactif (defaut), la commande part en cuisine', async () => {
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest(validOrderBody()));

    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: false }),
    );
  });

  it('S2: a emporter sans table, la commande attend un serveur par defaut', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const body = { ...validOrderBody(), service_type: 'takeaway' as const, tableNumber: undefined };
    const response = await POST(createMockRequest(body));
    const parsed = await parseResponse(response);

    expect(parsed.status).toBe(200);
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: true }),
    );
    expect(parsed.body.awaitingValidation).toBe(true);
  });

  it('S2: a emporter avec une table NON prouvee, la commande attend aussi', async () => {
    mockCheckDineInTable.mockResolvedValueOnce('TABLE_TOKEN_MISSING');
    const { POST } = await import('@/app/api/orders/route');
    await POST(createMockRequest({ ...validOrderBody(), service_type: 'takeaway' }));
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: true, tableNumber: undefined }),
    );
  });

  it('S2 temoin: reglage "directement en cuisine" actif, a emporter part en cuisine', async () => {
    mockValidateTenant.mockResolvedValueOnce({
      id: 'tenant-abc',
      currency: 'XAF',
      tax_rate: 0,
      service_charge_rate: 0,
      enable_tax: false,
      enable_service_charge: false,
      qr_orders_require_validation: false,
      takeaway_orders_direct_to_kitchen: true,
    } as never);
    const { POST } = await import('@/app/api/orders/route');
    await POST(
      createMockRequest({ ...validOrderBody(), service_type: 'takeaway', tableNumber: undefined }),
    );
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: false }),
    );
  });

  it('S2 temoin: le reglage general de validation QR l emporte sur le reglage a emporter', async () => {
    mockValidateTenant.mockResolvedValueOnce({
      id: 'tenant-abc',
      currency: 'XAF',
      tax_rate: 0,
      service_charge_rate: 0,
      enable_tax: false,
      enable_service_charge: false,
      qr_orders_require_validation: true,
      takeaway_orders_direct_to_kitchen: true,
    } as never);
    const { POST } = await import('@/app/api/orders/route');
    await POST(
      createMockRequest({ ...validOrderBody(), service_type: 'takeaway', tableNumber: undefined }),
    );
    expect(mockCreateOrderWithItems).toHaveBeenCalledWith(
      expect.objectContaining({ awaitingValidation: true }),
    );
  });

  it('C2: sans table prouvee, le plafond par adresse plus bas refuse au-dela', async () => {
    mockUnprovenIpCheck.mockResolvedValueOnce({ success: false });
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(
      createMockRequest({ ...validOrderBody(), service_type: 'takeaway', tableNumber: undefined }),
    );
    expect(response.status).toBe(429);
    expect(mockUnprovenIpCheck).toHaveBeenCalledWith('127.0.0.1:test-restaurant');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('C2 temoin: une commande a table prouvee ne consomme pas ce plafond', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    expect(response.status).toBe(200);
    expect(mockUnprovenIpCheck).not.toHaveBeenCalled();
  });

  it('should return success with pricing breakdown on valid order', async () => {
    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 1800,
      serviceChargeAmount: 1000,
      discountAmount: 0,
      total: 12800,
    });

    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-456',
      orderNumber: 'CMD-20260220-002',
      total: 12800,
    });

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.orderId).toBe('order-456');
    expect(body.orderNumber).toBe('CMD-20260220-002');
    expect(body.total).toBe(12800);

    // Verify pricing was called with correct args
    expect(mockCalculateOrderTotal).toHaveBeenCalledWith(
      10000,
      expect.objectContaining({
        tax_rate: 0,
        service_charge_rate: 0,
      }),
      0,
    );
  });

  // -- 8. Coupon usage incremented after success --------------

  it('should increment coupon usage after successful order with coupon', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-xyz' } as CouponValidationResult['coupon'],
    });

    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      discountAmount: 500,
      total: 9500,
    });

    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-789',
      orderNumber: 'CMD-20260220-003',
      total: 9500,
    });

    const { POST } = await import('@/app/api/orders/route');
    const bodyWithCoupon = { ...validOrderBody(), coupon_code: 'SAVE10' };
    const request = createMockRequest(bodyWithCoupon);
    const response = await POST(request);
    const { status } = await parseResponse(response);

    expect(status).toBe(200);
    expect(mockClaimUsage).toHaveBeenCalledWith('coupon-xyz');
  });

  // Panne de la reservation du coupon: message traduit (cle i18n), pas le
  // texte francais du service, et statut 500 (a reessayer).
  it('reservation du coupon en panne: 500 avec le message traduit', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-xyz' },
    } as unknown as CouponValidationResult);
    mockClaimUsage.mockRejectedValue(
      new ServiceError('Reservation du coupon indisponible', 'INTERNAL'),
    );

    const { POST } = await import('@/app/api/orders/route');
    const { status, body } = await parseResponse(
      await POST(createMockRequest({ ...validOrderBody(), coupon_code: 'SAVE10' })),
    );

    expect(status).toBe(500);
    expect(body.error).toBe('couponUnavailable');
  });

  // Temoin: un coupon epuise (claimUsage rend false) reste un refus net, 400.
  it('coupon epuise au moment de la reservation: 400 coupon invalide, aucune commande', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-xyz' },
    } as unknown as CouponValidationResult);
    mockClaimUsage.mockResolvedValue(false);

    const { POST } = await import('@/app/api/orders/route');
    const { status, body } = await parseResponse(
      await POST(createMockRequest({ ...validOrderBody(), coupon_code: 'SAVE10' })),
    );

    expect(status).toBe(400);
    expect(body.error).toBe('invalidCoupon');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  // Une exception inattendue (pas une ServiceError) n'est pas maquillee en
  // message de coupon: elle remonte a l'erreur serveur generique.
  it('exception inattendue pendant la reservation: erreur serveur, aucune commande', async () => {
    mockValidateCoupon.mockResolvedValue({
      valid: true,
      discountAmount: 500,
      coupon: { id: 'coupon-xyz' },
    } as unknown as CouponValidationResult);
    mockClaimUsage.mockRejectedValue(new Error('boom'));

    const { POST } = await import('@/app/api/orders/route');
    const { status, body } = await parseResponse(
      await POST(createMockRequest({ ...validOrderBody(), coupon_code: 'SAVE10' })),
    );

    expect(status).toBe(500);
    expect(body.error).not.toBe('couponUnavailable');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  // -- 9. ServiceError mapped to correct HTTP status ----------

  it('should map ServiceError CONFLICT to 409', async () => {
    mockValidateTenant.mockRejectedValue(new ServiceError('Conflit détecté', 'CONFLICT'));

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(409);
    expect(body.error).toBe('Conflit détecté');
  });

  // -- 10. Unknown error → 500 --------------------------------

  it('should return 500 when an unexpected error is thrown', async () => {
    mockValidateTenant.mockRejectedValue(new Error('Database connection lost'));

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(500);
    expect(body.error).toBe('serverError');
  });

  // -- 11. Empty items array → 400 ----------------------------

  it('should return 400 when items array is empty', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest({ items: [] });
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.error).toBe('invalidOrderData');
    expect(Array.isArray(body.details)).toBe(true);
    expect((body.details as string[]).length).toBeGreaterThan(0);
  });

  // -- 12. Order items validation failure → 400 --------------

  it('should return 400 when order items validation throws VALIDATION error', async () => {
    mockValidateOrderItems.mockRejectedValue(
      new ServiceError('Certains articles ne sont plus valides', 'VALIDATION', [
        'Article "Ghost Item" non trouvé',
      ]),
    );

    const { POST } = await import('@/app/api/orders/route');
    const request = createMockRequest(validOrderBody());
    const response = await POST(request);
    const { status, body } = await parseResponse(response);

    expect(status).toBe(400);
    expect(body.error).toBe('Certains articles ne sont plus valides');
    // Le convive lit QUEL article corriger.
    expect(body.details).toEqual(['Article "Ghost Item" non trouvé']);
  });

  it('erreur interne: le detail brut de la base ne sort jamais', async () => {
    mockValidateOrderItems.mockRejectedValue(
      new ServiceError('Erreur interne', 'INTERNAL', { message: 'relation secrete' }),
    );

    const { POST } = await import('@/app/api/orders/route');
    const { status, body } = await parseResponse(await POST(createMockRequest(validOrderBody())));

    expect(status).toBe(500);
    expect(body).not.toHaveProperty('details');
    expect(JSON.stringify(body)).not.toContain('relation secrete');
  });
});

// --- Auto-destock wiring ---------------------------------------
// The stock deduction (destock_order RPC) is scheduled via after() when the
// tenant plan grants inventory. These tests lock the WIRING: a sale must call
// destock, a plan without inventory must not, and a destock failure must never
// break the order (non-blocking) while still surfacing to Sentry.
describe('POST /api/orders - auto-destock wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    mockUntrustedRateLimitCheck.mockResolvedValue({ success: true });
    mockCouponClaimCheck.mockResolvedValue({ success: true });
    mockHeaders.mockResolvedValue(new Headers({ 'x-tenant-slug': 'test-restaurant' }));
    mockValidateTenant.mockResolvedValue({
      id: 'tenant-abc',
      currency: 'XAF',
      tax_rate: 0,
      service_charge_rate: 0,
      enable_tax: false,
      enable_service_charge: false,
      subscription_plan: 'business',
      subscription_status: 'active',
      trial_ends_at: null,
    });
    mockValidateOrderItems.mockResolvedValue({
      validatedTotal: 10000,
      verifiedPrices: new Map(),
      categoryIds: [],
      itemCategoryMap: new Map(),
    });
    mockDeterminePreparationZone.mockResolvedValue({
      orderZone: 'kitchen',
      categoryZoneMap: new Map(),
    });
    mockValidateCoupon.mockResolvedValue({ valid: true, discountAmount: 0, coupon: undefined });
    mockCalculateOrderTotal.mockReturnValue({
      subtotal: 10000,
      taxAmount: 0,
      serviceChargeAmount: 0,
      discountAmount: 0,
      total: 10000,
    });
    mockCreateOrderWithItems.mockResolvedValue({
      orderId: 'order-123',
      orderNumber: 'CMD-20260220-001',
      total: 10000,
    });
  });

  it('commande client: pose le marqueur first_guest_order (premiers pas)', async () => {
    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    expect((await parseResponse(response)).status).toBe(200);
    await vi.waitFor(() => {
      expect(mockAdminRpc).toHaveBeenCalledWith('claim_activation_event', {
        p_tenant_id: 'tenant-abc',
        p_event_key: 'first_guest_order',
      });
    });
  });

  it('destocks the order when the plan grants inventory', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockResolvedValue(1);

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { status } = await parseResponse(response);

    expect(status).toBe(200);
    // Wiring: the sale triggers stock deduction for the created order + tenant.
    // destock + low-stock check run in a non-awaited after() callback, so wait
    // for the microtasks (destock resolve + dynamic import) to flush.
    await vi.waitFor(() => {
      // Third argument is the acting operator: NULL/undefined on the anon
      // storefront channel (no operator), the POS user on the POS channel.
      expect(mockDestockOrder).toHaveBeenCalledWith('order-123', 'tenant-abc', undefined);
      expect(vi.mocked(checkAndNotifyLowStock)).toHaveBeenCalledWith('tenant-abc');
    });
  });

  it('does NOT destock when the plan lacks inventory', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(false);

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { status } = await parseResponse(response);

    expect(status).toBe(200);
    expect(mockDestockOrder).not.toHaveBeenCalled();
  });

  it('keeps the order successful and reports to Sentry when destock fails', async () => {
    vi.mocked(canAccessFeature).mockReturnValue(true);
    mockDestockOrder.mockRejectedValue(new Error('destock RPC boom'));

    const { POST } = await import('@/app/api/orders/route');
    const response = await POST(createMockRequest(validOrderBody()));
    const { status, body } = await parseResponse(response);

    // Non-blocking: the order still succeeds even if destock throws.
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    await vi.waitFor(() => {
      expect(vi.mocked(Sentry.captureException)).toHaveBeenCalledWith(
        expect.any(Error),
        // `channel` tells the two order channels apart when triaging in Sentry.
        expect.objectContaining({ tags: { area: 'inventory-destock', channel: 'convive' } }),
      );
    });
  });
});

// Constat E (audit pourboires 2026-11-20): le refus du pourboire selon le
// plan n'etait verifie par aucun test de route. La vraie garde de plan est
// branchee ici (getPlanLimits n'est pas simule); Pro sert de temoin positif.
describe('POST /api/orders - pourboire de la vitrine selon le plan', () => {
  const tenantOnPlan = (subscription_plan: string) => ({
    id: 'tenant-abc',
    currency: 'XAF',
    tax_rate: 0,
    service_charge_rate: 0,
    enable_tax: false,
    enable_service_charge: false,
    subscription_plan,
    subscription_status: 'active',
    trial_ends_at: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitCheck.mockResolvedValue({ success: true });
    mockUntrustedRateLimitCheck.mockResolvedValue({ success: true });
    mockCouponClaimCheck.mockResolvedValue({ success: true });
    mockHeaders.mockResolvedValue(new Headers({ 'x-tenant-slug': 'test-restaurant' }));
    mockValidateOrderItems.mockResolvedValue({
      validatedTotal: 10000,
      verifiedPrices: new Map(),
      categoryIds: [],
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
      orderId: 'order-123',
      orderNumber: 'CMD-20260220-001',
      total: 10000,
    });
  });

  it('Starter: une commande avec pourboire est refusee (401) et rien n est cree', async () => {
    mockValidateTenant.mockResolvedValue(tenantOnPlan('starter'));
    const { POST } = await import('@/app/api/orders/route');
    const res = await POST(createMockRequest({ ...validOrderBody(), tip_amount: 500 }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('Les pourboires ne sont pas inclus dans votre offre.');
    expect(mockCreateOrderWithItems).not.toHaveBeenCalled();
  });

  it('Pro: la meme commande avec pourboire passe', async () => {
    mockValidateTenant.mockResolvedValue(tenantOnPlan('pro'));
    const { POST } = await import('@/app/api/orders/route');
    const res = await POST(createMockRequest({ ...validOrderBody(), tip_amount: 500 }));
    expect(res.status).toBe(200);
    expect(mockCreateOrderWithItems).toHaveBeenCalled();
  });
});

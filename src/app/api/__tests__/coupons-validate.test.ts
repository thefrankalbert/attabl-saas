import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/rate-limit', () => ({
  orderLimiter: { check: vi.fn() },
  // D8: filet par (IP, restaurant), en plus de la limite par appareil.
  orderIpLimiter: { check: vi.fn().mockResolvedValue({ success: true }) },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}));

// DB-06: la lecture des coupons passe desormais par le client admin, la policy
// publique qui exposait toute la table ayant ete supprimee. Le module admin est
// marque server-only: sans ce mock, son import fait echouer la suite entiere.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({})),
}));

vi.mock('next/headers', () => ({
  headers: vi.fn(),
}));

vi.mock('@/services/coupon.service', () => ({
  createCouponService: vi.fn(),
}));

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn().mockResolvedValue((key: string) => {
    const map: Record<string, string> = {
      rateLimited: 'Trop de requetes',
      tenantNotIdentified: 'Tenant non identifie',
      tenantNotFound: 'Tenant non trouve',
      invalidRequestBody: 'Corps de requete invalide',
      invalidData: 'Donnees invalides',
      validationError: 'Erreur de validation',
    };
    return map[key] || key;
  }),
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------

import { POST } from '../coupons/validate/route';
import { orderLimiter, orderIpLimiter } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { createCouponService } from '@/services/coupon.service';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildRequest(body?: unknown, options?: { malformed?: boolean }): Request {
  if (options?.malformed) {
    return new Request('http://localhost:3000/api/coupons/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-valid-json{{{',
    });
  }
  return new Request('http://localhost:3000/api/coupons/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function mockRateLimit(allowed: boolean) {
  vi.mocked(orderLimiter.check).mockResolvedValue({
    success: allowed,
    limit: 20,
    remaining: allowed ? 19 : 0,
    reset: Date.now() + 60_000,
  });
}

function createMockSupabase(overrides?: {
  tenant?: { id: string } | null;
  tenantError?: { message: string } | null;
}) {
  const tenant = overrides?.tenant ?? { id: 'tenant-1' };
  const tenantError = overrides?.tenantError ?? null;

  // Tenant lookup now goes through the security-definer RPC get_tenant_by_slug,
  // which returns an array (TABLE function) - null means not found.
  const rpcResult = tenant ? [tenant] : null;

  return {
    rpc: vi.fn().mockResolvedValue({ data: rpcResult, error: tenantError }),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/coupons/validate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-tenant-slug': 'my-restaurant' }) as never,
    );
  });

  it('returns 429 when rate limited', async () => {
    mockRateLimit(false);

    const res = await POST(buildRequest({ code: 'SAVE10', subtotal: 5000 }));
    const json = (await res.json()) as { error: string };

    expect(res.status).toBe(429);
    expect(json.error).toContain('Trop de requ');
  });

  it('D8: la limite vise (restaurant, appareil), le filet (IP, restaurant)', async () => {
    mockRateLimit(false);
    vi.mocked(orderIpLimiter.check).mockResolvedValue({ success: true } as never);
    await POST(
      buildRequest({
        code: 'SAVE10',
        subtotal: 5000,
        device_id: '77777777-7777-4777-a777-777777777777',
      }),
    );
    // Compteurs propres a la validation, distincts de ceux de la commande.
    expect(orderLimiter.check).toHaveBeenCalledWith(
      'coupon-validate:my-restaurant:dev:77777777-7777-4777-a777-777777777777',
    );
    expect(orderIpLimiter.check).toHaveBeenCalledWith('coupon-validate:127.0.0.1:my-restaurant');
    expect(orderLimiter.check).not.toHaveBeenCalledWith(
      'my-restaurant:dev:77777777-7777-4777-a777-777777777777',
    );
  });

  it('D8 temoin: changer d appareil ne contourne pas le filet par IP', async () => {
    mockRateLimit(true);
    vi.mocked(orderIpLimiter.check).mockResolvedValueOnce({ success: false } as never);
    const res = await POST(
      buildRequest({
        code: 'SAVE10',
        subtotal: 5000,
        device_id: '88888888-8888-4888-a888-888888888888',
      }),
    );
    expect(res.status).toBe(429);
  });

  it('returns 400 with masked error when x-tenant-slug header is missing and no body fallback', async () => {
    mockRateLimit(true);
    vi.mocked(headers).mockResolvedValue(new Headers() as never);

    // No tenantSlug in body either - should fall through to masked error
    const res = await POST(buildRequest({ code: 'SAVE10', subtotal: 5000 }));
    const json = (await res.json()) as { error: string };

    expect(res.status).toBe(400);
    // Internal "Tenant non identifie" is masked as a generic invalid-code message
    // so we don't leak architecture details to end users.
    expect(json.error).toBe('Code promo invalide');
  });

  it('returns 404 with masked error when tenant is not found', async () => {
    mockRateLimit(true);
    const mock = createMockSupabase({ tenant: null, tenantError: { message: 'Not found' } });
    vi.mocked(createClient).mockResolvedValue(mock as never);

    const res = await POST(buildRequest({ code: 'SAVE10', subtotal: 5000 }));
    const json = (await res.json()) as { error: string };

    expect(res.status).toBe(404);
    // "Tenant non trouve" is masked as a generic invalid-code message.
    expect(json.error).toBe('Code promo invalide');
  });

  it('returns 400 when body is malformed JSON', async () => {
    mockRateLimit(true);
    const mock = createMockSupabase();
    vi.mocked(createClient).mockResolvedValue(mock as never);

    const res = await POST(buildRequest(undefined, { malformed: true }));
    const json = (await res.json()) as { error: string };

    expect(res.status).toBe(400);
    expect(json.error).toBeDefined();
  });

  it('returns 400 when code is missing', async () => {
    mockRateLimit(true);
    const mock = createMockSupabase();
    vi.mocked(createClient).mockResolvedValue(mock as never);

    const res = await POST(buildRequest({ subtotal: 5000 }));
    const json = (await res.json()) as { error: string };

    expect(res.status).toBe(400);
    expect(json.error).toBeDefined();
  });

  it('returns coupon validation result on success', async () => {
    mockRateLimit(true);
    const mock = createMockSupabase();
    vi.mocked(createClient).mockResolvedValue(mock as never);
    vi.mocked(createCouponService).mockReturnValue({
      validateCoupon: vi.fn().mockResolvedValue({
        valid: true,
        discount: 500,
        discountType: 'fixed',
      }),
    } as never);

    const res = await POST(buildRequest({ code: 'SAVE10', subtotal: 5000 }));
    const json = (await res.json()) as { valid: boolean; discount: number };

    expect(res.status).toBe(200);
    expect(json.valid).toBe(true);
    expect(json.discount).toBe(500);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimitCheck = vi.fn();
const mockGetClientIp = vi.fn(() => '127.0.0.1');
const mockVerifyOrigin = vi.fn(() => null);
const mockCompleteOnboarding = vi.fn();
const mockRevalidateTag = vi.fn();

vi.mock('@/services/storage-cleanup.service', () => ({
  getStorageCleanup: () => ({
    imageUrlsOf: async () => [],
    logoUrlOf: async () => [],
    release: async () => undefined,
    releaseUnreferencedFiles: async () => undefined,
    purgeTenant: async () => undefined,
  }),
}));
vi.mock('@/lib/rate-limit', () => ({
  onboardingCompleteLimiter: { check: mockRateLimitCheck },
  getClientIp: mockGetClientIp,
}));

vi.mock('@/lib/csrf', () => ({
  verifyOrigin: mockVerifyOrigin,
}));

vi.mock('next/cache', () => ({
  revalidateTag: mockRevalidateTag,
}));

vi.mock('@/services/onboarding.service', () => ({
  createOnboardingService: vi.fn(() => ({
    completeOnboarding: mockCompleteOnboarding,
  })),
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const mockSupabase = {
  auth: {
    getUser: vi.fn(),
  },
  from: vi.fn(),
};

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}));

const mockResolveSessionAdminUser = vi.fn().mockResolvedValue({
  ok: true,
  userId: 'user-1',
  adminUser: { tenant_id: 'tenant-1', isOwner: true },
});

vi.mock('@/lib/auth/session-admin-user', () => ({
  resolveSessionAdminUser: (...args: unknown[]) => mockResolveSessionAdminUser(...args),
}));

describe('POST /api/onboarding/complete', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockResolveSessionAdminUser.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      adminUser: { tenant_id: 'tenant-1', isOwner: true },
    });

    mockRateLimitCheck.mockResolvedValue({ success: true });
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'admin_users') {
        const chain = (): Record<string, ReturnType<typeof vi.fn>> => {
          const c: Record<string, ReturnType<typeof vi.fn>> = {};
          c.single = vi.fn().mockResolvedValue({
            data: { tenant_id: 'tenant-1', postes: ['owner'] },
            error: null,
          });
          c.eq = vi.fn().mockImplementation(() => c);
          return c;
        };
        return { select: vi.fn(() => chain()) };
      }
      return { select: vi.fn() };
    });
    mockCompleteOnboarding.mockResolvedValue({ slug: 'tenant-demo' });
  });

  function createRequest(body: unknown): Request {
    return new Request('http://localhost/api/onboarding/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('returns 401 when user is not authenticated', async () => {
    mockResolveSessionAdminUser.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: 'Non authentifie',
    });

    const { POST } = await import('@/app/api/onboarding/complete/route');
    const response = await POST(
      createRequest({ data: { country: 'Burkina Faso', currency: 'XOF' } }),
    );
    const json = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(json.error).toBe('Non authentifie');
  });

  it('returns 403 when authenticated user has no tenant', async () => {
    mockResolveSessionAdminUser.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: 'Compte etablissement introuvable',
    });

    const { POST } = await import('@/app/api/onboarding/complete/route');
    const response = await POST(
      createRequest({ data: { country: 'Burkina Faso', currency: 'XOF' } }),
    );
    const json = (await response.json()) as { error: string };

    expect(response.status).toBe(403);
    expect(json.error).toBe('Compte etablissement introuvable');
  });

  it('returns 403 when user is not owner', async () => {
    mockResolveSessionAdminUser.mockResolvedValueOnce({
      ok: true,
      userId: 'user-1',
      adminUser: { tenant_id: 'tenant-1', isOwner: false },
    });

    const { POST } = await import('@/app/api/onboarding/complete/route');
    const response = await POST(
      createRequest({ data: { country: 'Burkina Faso', currency: 'XOF' } }),
    );
    const json = (await response.json()) as { error: string };

    expect(response.status).toBe(403);
    expect(json.error).toBe('Permissions insuffisantes');
    expect(mockCompleteOnboarding).not.toHaveBeenCalled();
  });

  it('returns success when auth and tenant checks pass', async () => {
    const { POST } = await import('@/app/api/onboarding/complete/route');
    const response = await POST(
      createRequest({
        data: {
          country: 'Burkina Faso',
          restaurantName: 'Demo Restaurant',
          venueType: 'restaurant',
          cuisineType: 'africaine',
          currency: 'XOF',
          language: 'fr-FR',
          taxEnabled: true,
          taxRate: 18,
          serviceChargeEnabled: false,
          serviceChargeRate: 0,
        },
      }),
    );
    const json = (await response.json()) as { success: boolean; slug: string };

    expect(response.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.slug).toBe('tenant-demo');
    expect(mockCompleteOnboarding).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({
        currency: 'XOF',
        language: 'fr-FR',
      }),
    );
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceError } from '@/services/errors';

// POST /api/mobile/account-deletion: meme service et memes gardes que l'action
// web, identite lue sur le jeton Bearer de l'application iOS.

const {
  getUser,
  getClaims,
  limiterCheck,
  closeOwnerRestaurant,
  deleteStaffAccount,
  revalidateTag,
  revokeAppleAuthorization,
} = vi.hoisted(() => ({
  getUser: vi.fn(),
  getClaims: vi.fn(),
  limiterCheck: vi.fn(),
  closeOwnerRestaurant: vi.fn(),
  deleteStaffAccount: vi.fn(),
  revalidateTag: vi.fn(),
  revokeAppleAuthorization: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser, getClaims } }),
}));
vi.mock('next/cache', () => ({ revalidateTag }));
vi.mock('@/lib/auth/apple-revocation', () => ({ revokeAppleAuthorization }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/stripe/server', () => ({ stripe: {} }));
vi.mock('@/lib/rate-limit', () => ({ adminResetLimiter: { check: limiterCheck } }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/services/account-deletion.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/account-deletion.service')>()),
  createAccountDeletionService: () => ({ closeOwnerRestaurant, deleteStaffAccount }),
}));

const { POST } = await import('@/app/api/mobile/account-deletion/route');

function req(body: unknown, token: string | null = 'jwt-1'): Request {
  return new Request('http://localhost/api/mobile/account-deletion', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function call(body: unknown, token?: string | null) {
  const res = await POST(req(body, token));
  return { status: res.status, json: await res.json() };
}

const user = (factors: { status: string }[] = []) => ({ id: 'u-1', factors });
const now = () => Math.floor(Date.now() / 1000);
// Revendications d'un jeton tout juste emis apres une reconnexion (amr frais).
const claims = (extra: Record<string, unknown> = {}) => ({
  data: {
    claims: {
      aal: 'aal1',
      iat: now(),
      amr: [{ method: 'password', timestamp: now() }],
      ...extra,
    },
  },
  error: null,
});

describe('POST /api/mobile/account-deletion', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    getUser.mockReset().mockResolvedValue({ data: { user: user() }, error: null });
    getClaims.mockReset().mockResolvedValue(claims());
    limiterCheck.mockReset().mockResolvedValue({ success: true });
    closeOwnerRestaurant.mockReset().mockResolvedValue({ alreadyClosed: false });
    deleteStaffAccount.mockReset().mockResolvedValue(undefined);
    revalidateTag.mockReset();
    revokeAppleAuthorization.mockReset().mockResolvedValue(undefined);
  });

  it('no token: forbidden, nothing read', async () => {
    const res = await call({ kind: 'staff', confirmation: 'supprimer' }, null);
    expect(res).toEqual({ status: 403, json: { error: 'forbidden' } });
    expect(getUser).not.toHaveBeenCalled();
  });

  it('invalid body (not JSON, owner without tenantSlug, empty confirmation): invalid', async () => {
    expect((await call('{oops')).json).toEqual({ error: 'invalid' });
    expect((await call({ kind: 'owner', confirmation: 'Chez A' })).json).toEqual({
      error: 'invalid',
    });
    expect((await call({ kind: 'staff', confirmation: '  ' })).status).toBe(400);
    expect(deleteStaffAccount).not.toHaveBeenCalled();
  });

  it('identity comes from the bearer token, verified by the Auth server', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
      status: 403,
      json: { error: 'forbidden' },
    });
    expect(getUser).toHaveBeenCalledWith('jwt-1');
  });

  it('account with a verified factor: refused in aal1, allowed in aal2 (claims of THIS token)', async () => {
    getUser.mockResolvedValue({ data: { user: user([{ status: 'verified' }]) }, error: null });
    expect((await call({ kind: 'staff', confirmation: 'supprimer' })).json).toEqual({
      error: 'forbidden',
    });
    expect(getClaims).toHaveBeenCalledWith('jwt-1');
    getClaims.mockResolvedValue(
      claims({
        aal: 'aal2',
        amr: [
          { method: 'totp', timestamp: now() },
          { method: 'password', timestamp: now() - 3600 },
        ],
      }),
    );
    expect((await call({ kind: 'staff', confirmation: 'supprimer' })).json).toEqual({
      status: 'deleted',
    });
  });

  it('K7.13: last sign-in older than 5 minutes is refused, even with a freshly refreshed iat', async () => {
    getClaims.mockResolvedValue(
      claims({ iat: now(), amr: [{ method: 'password', timestamp: now() - 301 }] }),
    );
    expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
      status: 403,
      json: { error: 'forbidden' },
    });
    expect(getClaims).toHaveBeenCalledWith('jwt-1');
    expect(deleteStaffAccount).not.toHaveBeenCalled();
  });

  it('K7.13: missing or unreadable amr fails closed', async () => {
    getClaims.mockResolvedValue(claims({ amr: undefined }));
    expect((await call({ kind: 'staff', confirmation: 'supprimer' })).status).toBe(403);
    getClaims.mockResolvedValue(claims({ amr: [] }));
    expect((await call({ kind: 'staff', confirmation: 'supprimer' })).status).toBe(403);
    getClaims.mockResolvedValue({ data: null, error: { message: 'bad jwt' } });
    expect((await call({ kind: 'staff', confirmation: 'supprimer' })).status).toBe(403);
    expect(deleteStaffAccount).not.toHaveBeenCalled();
  });

  it('K7.13: account with a verified factor, fresh sign-in but still aal1: refused', async () => {
    getUser.mockResolvedValue({ data: { user: user([{ status: 'verified' }]) }, error: null });
    expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
      status: 403,
      json: { error: 'forbidden' },
    });
    expect(deleteStaffAccount).not.toHaveBeenCalled();
  });

  it('rate limited per account', async () => {
    limiterCheck.mockResolvedValue({ success: false });
    expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
      status: 429,
      json: { error: 'rateLimited' },
    });
    expect(limiterCheck).toHaveBeenCalledWith('account-deletion:u-1');
    expect(deleteStaffAccount).not.toHaveBeenCalled();
  });

  it('staff: deletes the account on the ios channel', async () => {
    expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
      status: 200,
      json: { status: 'deleted' },
    });
    expect(deleteStaffAccount).toHaveBeenCalledWith({
      userId: 'u-1',
      confirmation: 'supprimer',
      channel: 'ios',
    });
  });

  it('owner: closes the named restaurant and refreshes its caches', async () => {
    const res = await call({ kind: 'owner', tenantSlug: 'chez-a', confirmation: 'Chez A' });
    expect(res).toEqual({ status: 200, json: { status: 'deleted' } });
    expect(closeOwnerRestaurant).toHaveBeenCalledWith({
      userId: 'u-1',
      tenantSlug: 'chez-a',
      confirmation: 'Chez A',
      channel: 'ios',
    });
    expect(revalidateTag).toHaveBeenCalledTimes(2);
  });

  it('service errors map to the same codes as the web action', async () => {
    const cases: [ServiceError | Error, number, string][] = [
      [new ServiceError('x', 'VALIDATION'), 422, 'mismatch'],
      [new ServiceError('x', 'CONFLICT'), 409, 'ownerMustClose'],
      [new ServiceError('x', 'UNAUTHORIZED'), 403, 'forbidden'],
      [new ServiceError('x', 'NOT_FOUND'), 403, 'forbidden'],
      [new ServiceError('x', 'INTERNAL'), 500, 'failed'],
      [new Error('boom'), 500, 'failed'],
    ];
    for (const [err, status, code] of cases) {
      closeOwnerRestaurant.mockRejectedValueOnce(err);
      expect(await call({ kind: 'owner', tenantSlug: 'chez-a', confirmation: 'x' })).toEqual({
        status,
        json: { error: code },
      });
    }
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  describe('compte lie a Apple', () => {
    // Format GoTrue: `id` = sub Apple, `identity_id` = UUID interne de la ligne.
    const SUB = '000123.abcdef0123456789abcdef0123456789.1234';
    const appleUser = () => ({
      id: 'u-1',
      factors: [],
      identities: [
        { id: 'g-1', identity_id: 'uuid-g', provider: 'google', identity_data: { sub: 'g-1' } },
        {
          id: SUB,
          identity_id: '5c1f0a52-3a1c-4d5e-9d0e-2f6b8f0c1a11',
          provider: 'apple',
          identity_data: { sub: SUB },
        },
      ],
    });
    const body = { kind: 'staff', confirmation: 'supprimer', appleAuthorizationCode: 'c-apple' };

    beforeEach(() => {
      getUser.mockResolvedValue({ data: { user: appleUser() }, error: null });
    });

    it('staff without code: forbidden, no quota used, nothing deleted', async () => {
      expect(await call({ kind: 'staff', confirmation: 'supprimer' })).toEqual({
        status: 403,
        json: { error: 'forbidden' },
      });
      expect(limiterCheck).not.toHaveBeenCalled();
      expect(deleteStaffAccount).not.toHaveBeenCalled();
      expect(revokeAppleAuthorization).not.toHaveBeenCalled();
    });

    it('staff with code: revocation is handed to the service, compared with identity.id', async () => {
      expect(await call(body)).toEqual({ status: 200, json: { status: 'deleted' } });
      const arg = deleteStaffAccount.mock.calls[0][0];
      expect(revokeAppleAuthorization).not.toHaveBeenCalled(); // c'est le service qui l'appelle
      await arg.avantEffacement();
      expect(revokeAppleAuthorization).toHaveBeenCalledTimes(1);
      expect(revokeAppleAuthorization).toHaveBeenCalledWith({
        code: 'c-apple',
        expectedSubs: [SUB],
      });
    });

    it('several Apple identities: all their subs are accepted by the revocation', async () => {
      const u = appleUser();
      u.identities.push({
        id: 'autre-sub',
        identity_id: 'uuid-2',
        provider: 'apple',
        identity_data: { sub: 'autre-sub' },
      });
      getUser.mockResolvedValue({ data: { user: u }, error: null });
      expect((await call(body)).status).toBe(200);
      await deleteStaffAccount.mock.calls[0][0].avantEffacement();
      expect(revokeAppleAuthorization).toHaveBeenCalledWith({
        code: 'c-apple',
        expectedSubs: [SUB, 'autre-sub'],
      });
    });

    it('owner: the code is ignored, no revocation', async () => {
      const res = await call({ ...body, kind: 'owner', tenantSlug: 'chez-a' });
      expect(res.status).toBe(200);
      expect(closeOwnerRestaurant).toHaveBeenCalledTimes(1);
      expect(deleteStaffAccount).not.toHaveBeenCalled();
      expect(revokeAppleAuthorization).not.toHaveBeenCalled();
    });

    it('account without Apple identity: the code is ignored, no hook', async () => {
      getUser.mockResolvedValue({
        data: { user: { id: 'u-1', factors: [], identities: [{ id: 'g-1', provider: 'google' }] } },
        error: null,
      });
      expect((await call(body)).status).toBe(200);
      expect(deleteStaffAccount).toHaveBeenCalledWith({
        userId: 'u-1',
        confirmation: 'supprimer',
        channel: 'ios',
      });
      expect(deleteStaffAccount.mock.calls[0][0]).not.toHaveProperty('avantEffacement');
    });

    it('revocation errors keep their code: wrong code or account 403, Apple down 500', async () => {
      deleteStaffAccount.mockRejectedValueOnce(new ServiceError('x', 'UNAUTHORIZED'));
      expect(await call(body)).toEqual({ status: 403, json: { error: 'forbidden' } });
      deleteStaffAccount.mockRejectedValueOnce(new ServiceError('x', 'INTERNAL'));
      expect(await call(body)).toEqual({ status: 500, json: { error: 'failed' } });
    });

    it('a code longer than 2048 characters is invalid', async () => {
      const res = await call({ ...body, appleAuthorizationCode: 'x'.repeat(2049) });
      expect(res).toEqual({ status: 400, json: { error: 'invalid' } });
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/rate-limit', () => ({
  invitationValidateLimiter: { check: vi.fn() },
  invitationPublicIpLimiter: { check: vi.fn() },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn().mockReturnValue({}),
}));

vi.mock('@/services/invitation.service', () => ({
  createInvitationService: vi.fn(),
}));

const { mockGetUser } = vi.hoisted(() => ({ mockGetUser: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: mockGetUser } })),
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------

import { POST } from '../invitations/validate/route';
import { invitationPublicIpLimiter, invitationValidateLimiter } from '@/lib/rate-limit';
import { hashInvitationToken } from '@/lib/invitation-token';
import { createInvitationService } from '@/services/invitation.service';
import { ServiceError } from '@/services/errors';
import { INVITE_INTENT_COOKIE, signInviteIntent } from '@/lib/auth/invite-intent';

const VALID_TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

function buildRequest(token: string | null): Request {
  return new Request('http://localhost:3000/api/invitations/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(token === null ? {} : { token }),
  });
}

function allowRateLimit(allowed: boolean) {
  vi.mocked(invitationPublicIpLimiter.check).mockResolvedValue({
    success: true,
    limit: 120,
    remaining: 119,
    reset: Date.now() + 600_000,
  });
  vi.mocked(invitationValidateLimiter.check).mockResolvedValue({
    success: allowed,
    limit: 30,
    remaining: allowed ? 29 : 0,
    reset: Date.now() + 600_000,
  });
}

function mockValidateToken(impl: () => Promise<unknown>) {
  const validateTokenHash = vi.fn().mockImplementation(impl);
  vi.mocked(createInvitationService).mockReturnValue({
    validateToken: vi.fn().mockImplementation(impl),
    validateTokenHash,
  } as unknown as ReturnType<typeof createInvitationService>);
  return validateTokenHash;
}

const LINK_INVITATION = {
  id: 'inv-lien',
  tenant_id: 't-1',
  canal: 'lien',
  prenom_prevu: 'Awa',
  postes: ['waiter'],
  tenants: { name: 'Le Jardin', logo_url: null },
};

function cookieRequest(cookie: string): Request {
  return new Request('http://localhost:3000/api/invitations/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: `${INVITE_INTENT_COOKIE}=${cookie}` },
    body: '{}',
  });
}

describe('POST /api/invitations/validate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    allowRateLimit(true);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'cle-de-test');
    mockGetUser.mockResolvedValue({ data: { user: null } });
  });

  it('returns 200 { valid: true } for a valid token, with what the invitee needs to see', async () => {
    mockValidateToken(() => Promise.resolve({ ...LINK_INVITATION }));
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).toEqual({
      valid: true,
      canal: 'lien',
      firstName: 'Awa',
      postes: ['waiter'],
      restaurant: { name: 'Le Jardin', logoUrl: null },
      sessionEmail: null,
      viaCookie: false,
    });
    // Ni jeton, ni empreinte, ni numero dans la reponse.
    expect(JSON.stringify(json)).not.toContain(VALID_TOKEN);
  });

  it('renvoie l adresse de la session deja ouverte (Connecte en tant que)', async () => {
    mockValidateToken(() => Promise.resolve({ ...LINK_INVITATION }));
    mockGetUser.mockResolvedValue({ data: { user: { email: 'awa@gmail.com' } } });
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(((await res.json()) as { sessionEmail: string }).sessionEmail).toBe('awa@gmail.com');
  });

  it('sans jeton ni cookie: 400, service jamais appele', async () => {
    const res = await POST(buildRequest(null));
    expect(res.status).toBe(400);
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('sans jeton, lit le cookie signe (identifiant + empreinte) et cle le limiteur sur l invitation (N3)', async () => {
    const validateTokenHash = mockValidateToken(() => Promise.resolve({ ...LINK_INVITATION }));
    const res = await POST(cookieRequest(signInviteIntent('inv-lien', 'empreinte-1')));
    expect(res.status).toBe(200);
    expect(validateTokenHash).toHaveBeenCalledWith('empreinte-1', 'inv-lien');
    expect(invitationValidateLimiter.check).toHaveBeenCalledWith('invitation:inv-lien');
    expect(invitationValidateLimiter.check).not.toHaveBeenCalledWith('');
  });

  it('cookie falsifie: ignore, 400', async () => {
    const vrai = signInviteIntent('inv-lien', 'empreinte-1');
    const res = await POST(cookieRequest(`${vrai.split('.')[0]}.AAAA`));
    expect(res.status).toBe(400);
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('cookie valide mais invitation e-mail: 404 (le cookie ne vaut que pour un lien)', async () => {
    mockValidateToken(() => Promise.resolve({ ...LINK_INVITATION, canal: 'email' }));
    const res = await POST(cookieRequest(signInviteIntent('inv-lien', 'empreinte-1')));
    expect(res.status).toBe(404);
  });

  it('returns 404 { valid: false } when the token is unknown', async () => {
    mockValidateToken(() => Promise.reject(new ServiceError('Introuvable', 'NOT_FOUND')));
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ valid: false });
  });

  it('returns 410 { valid: false, expired: true } when the token expired', async () => {
    mockValidateToken(() => Promise.reject(new ServiceError('Expire', 'VALIDATION')));
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ valid: false, expired: true });
  });

  it('returns 400 for a malformed token without touching the service', async () => {
    const res = await POST(buildRequest('not-a-token'));
    expect(res.status).toBe(400);
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('returns 429 when the validate limiter trips', async () => {
    allowRateLimit(false);
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(res.status).toBe(429);
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('M3: keys the limiter by the token HASH, never the raw token', async () => {
    mockValidateToken(() => Promise.resolve({ id: 'inv-1' }));
    await POST(buildRequest(VALID_TOKEN));
    expect(invitationValidateLimiter.check).toHaveBeenCalledWith(hashInvitationToken(VALID_TOKEN));
    expect(invitationValidateLimiter.check).not.toHaveBeenCalledWith(VALID_TOKEN);
  });

  it('M3: a per-IP budget also applies (429 even when the per-token counter is fresh)', async () => {
    allowRateLimit(true);
    vi.mocked(invitationPublicIpLimiter.check).mockResolvedValue({
      success: false,
      limit: 120,
      remaining: 0,
      reset: Date.now() + 600_000,
    });
    const res = await POST(buildRequest(VALID_TOKEN));
    expect(res.status).toBe(429);
    expect(invitationPublicIpLimiter.check).toHaveBeenCalledWith('127.0.0.1');
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('returns 400 when the body is not JSON, and never reads the token from the URL', async () => {
    const res = await POST(
      new Request(`http://localhost:3000/api/invitations/validate?token=${VALID_TOKEN}`, {
        method: 'POST',
        body: 'pas du json',
      }),
    );
    expect(res.status).toBe(400);
    expect(createInvitationService).not.toHaveBeenCalled();
  });
});

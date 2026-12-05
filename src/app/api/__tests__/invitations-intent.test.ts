import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/rate-limit', () => ({
  invitationValidateLimiter: { check: vi.fn() },
  invitationPublicIpLimiter: { check: vi.fn() },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn().mockReturnValue({}) }));
vi.mock('@/services/invitation.service', () => ({ createInvitationService: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { POST, DELETE } from '../invitations/intent/route';
import { invitationPublicIpLimiter, invitationValidateLimiter } from '@/lib/rate-limit';
import { createInvitationService } from '@/services/invitation.service';
import { ServiceError } from '@/services/errors';
import { INVITE_INTENT_COOKIE, verifyInviteIntent } from '@/lib/auth/invite-intent';
import { hashInvitationToken } from '@/lib/invitation-token';

const TOKEN = 'b'.repeat(64);

function request(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://attabl.com/api/invitations/intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'https://attabl.com', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function mockInvitation(impl: () => Promise<unknown>) {
  const validateTokenHash = vi.fn().mockImplementation(impl);
  vi.mocked(createInvitationService).mockReturnValue({ validateTokenHash } as never);
  return validateTokenHash;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'cle-de-test');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://attabl.com');
  vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
  vi.mocked(invitationValidateLimiter.check).mockResolvedValue({
    success: true,
    limit: 30,
    remaining: 29,
    reset: Date.now() + 60_000,
  });
  vi.mocked(invitationPublicIpLimiter.check).mockResolvedValue({
    success: true,
    limit: 120,
    remaining: 119,
    reset: Date.now() + 60_000,
  });
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/invitations/intent (correction H3)', () => {
  it('sans origine (site tiers, formulaire auto-poste) : 403, aucun cookie', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = await POST(
      new Request('https://attabl.com/api/invitations/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'https://pirate.example' },
        body: JSON.stringify({ token: TOKEN }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded'])(
    'corps %s : 415, aucun cookie',
    async (type) => {
      const res = await POST(request(`token=${TOKEN}`, { 'Content-Type': type }));
      expect(res.status).toBe(415);
      expect(res.headers.get('set-cookie')).toBeNull();
    },
  );

  it('jeton invalide : 404 sans cookie', async () => {
    mockInvitation(() => Promise.reject(new ServiceError('introuvable', 'NOT_FOUND')));
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(404);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('invitation e-mail : 404 (le parcours Google ne vaut que pour un lien)', async () => {
    mockInvitation(() => Promise.resolve({ id: 'inv-1', canal: 'email' }));
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(404);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('jeton valide : cookie httpOnly, Secure, SameSite=Lax, 15 min, sans le jeton brut', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const validateTokenHash = mockInvitation(() =>
      Promise.resolve({ id: 'inv-lien', canal: 'lien' }),
    );
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(validateTokenHash).toHaveBeenCalledWith(hashInvitationToken(TOKEN));
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${INVITE_INTENT_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Max-Age=900/);
    expect(setCookie).not.toContain(TOKEN);
    const value = decodeURIComponent(setCookie.split(';')[0].split('=').slice(1).join('='));
    expect(verifyInviteIntent(value)).toMatchObject({
      invitationId: 'inv-lien',
      tokenHash: hashInvitationToken(TOKEN),
    });
  });

  it('limiteur : 429', async () => {
    vi.mocked(invitationValidateLimiter.check).mockResolvedValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(429);
    expect(createInvitationService).not.toHaveBeenCalled();
  });

  it('M3 : la cle du limiteur est l empreinte du jeton, jamais le jeton brut', async () => {
    mockInvitation(async () => ({ id: 'inv-lien', canal: 'lien' }));
    await POST(request({ token: TOKEN }));
    // Temoin positif : l'empreinte est bien la cle.
    expect(invitationValidateLimiter.check).toHaveBeenCalledWith(hashInvitationToken(TOKEN));
    // Temoin negatif : le jeton brut n'a servi de cle a aucun limiteur.
    expect(invitationValidateLimiter.check).not.toHaveBeenCalledWith(TOKEN);
    expect(invitationPublicIpLimiter.check).not.toHaveBeenCalledWith(TOKEN);
  });

  it('M3 : borne par adresse IP, 429 meme quand le compteur du jeton est vierge', async () => {
    vi.mocked(invitationPublicIpLimiter.check).mockResolvedValue({
      success: false,
      limit: 120,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(429);
    expect(invitationPublicIpLimiter.check).toHaveBeenCalledWith('127.0.0.1');
    expect(createInvitationService).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/invitations/intent (ouverture de /signup)', () => {
  it('efface le cookie, sans rien d autre', async () => {
    const res = await DELETE(
      new Request('https://attabl.com/api/invitations/intent', {
        method: 'DELETE',
        headers: { origin: 'https://attabl.com' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${INVITE_INTENT_COOKIE}=;`));
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect(createInvitationService).not.toHaveBeenCalled();
  });
});

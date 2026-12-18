import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/**
 * POST /api/activation: CSRF, limites (fail-closed) AVANT tout appel Auth, puis
 * drapeau serveur password_step pose AVANT la session, puis jeton Supabase invite consomme.
 */

const {
  verifyOrigin,
  ipCheck,
  tokenCheck,
  prepareActivation,
  finishActivation,
  activationAccount,
  verifyOtp,
  getUser,
  getClaims,
  signOut,
  updateUserById,
} = vi.hoisted(() => ({
  verifyOrigin: vi.fn(),
  ipCheck: vi.fn(),
  tokenCheck: vi.fn(),
  prepareActivation: vi.fn(),
  finishActivation: vi.fn(),
  activationAccount: vi.fn(),
  verifyOtp: vi.fn(),
  getUser: vi.fn(),
  getClaims: vi.fn(),
  signOut: vi.fn(),
  updateUserById: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/csrf', () => ({ verifyOrigin }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIp: () => '2001:db8:1:2::/64',
  getClientIpBrute: () => '2001:db8:1:2::abcd',
  invitationPublicIpLimiter: { check: ipCheck },
  invitationAcceptLimiter: { check: tokenCheck },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ auth: { admin: { updateUserById } } }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { verifyOtp, getUser, getClaims, signOut } }),
}));
vi.mock('@/services/platform-client.service', () => ({
  createPlatformClientService: () => ({ prepareActivation, finishActivation, activationAccount }),
}));

import { GET, POST } from '../activation/route';
import { maskEmail } from '@/lib/auth/mask-email';

// Built at runtime: a literal base64 JSON payload is flagged as a JWT secret by Semgrep.
const TOKEN = `${Buffer.from(JSON.stringify({ userId: 'u-1' })).toString('base64url')}.signature-de-test`;

function req(body: unknown): Request {
  return new Request('http://localhost/api/activation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'http://localhost' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-key';
  verifyOrigin.mockReturnValue(null);
  ipCheck.mockResolvedValue({ success: true, limit: 120 });
  tokenCheck.mockResolvedValue({ success: true });
  prepareActivation.mockResolvedValue({
    ok: true,
    userId: 'u-1',
    email: 'awa@jardin.test',
    tokenHash: 'hash-123',
  });
  verifyOtp.mockResolvedValue({ data: {}, error: null });
  updateUserById.mockResolvedValue({ error: null });
  getClaims.mockResolvedValue({ data: { claims: { session_id: 'sess-1' } }, error: null });
  signOut.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({ data: { user: null } });
});

afterEach(() => vi.unstubAllEnvs());

describe('POST /api/activation', () => {
  it('active: drapeau pose, verifyOtp invite, nonce efface, suite = mot de passe', async () => {
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: '/reset-password?activation=1' });
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-123', type: 'invite' });
    expect(finishActivation).toHaveBeenCalledWith('u-1', 'awa@jardin.test', expect.any(Object));
    // Le drapeau est serveur (app_metadata), jamais un cookie, et pose AVANT la session.
    expect(updateUserById).toHaveBeenNthCalledWith(1, 'u-1', {
      app_metadata: expect.objectContaining({ password_step: 'activation' }),
    });
    expect(updateUserById.mock.invocationCallOrder[0]).toBeLessThan(
      verifyOtp.mock.invocationCallOrder[0],
    );
    // Puis lie a la session ouverte par le lien (session_id du jeton verifie).
    expect(updateUserById).toHaveBeenNthCalledWith(2, 'u-1', {
      app_metadata: expect.objectContaining({
        password_step: 'activation',
        password_step_session: 'sess-1',
        password_step_at: expect.any(String),
      }),
    });
    expect(res.headers.get('set-cookie') ?? '').toBe('');
  });

  it('drapeau impossible a poser: AUCUNE session ouverte (echec ferme), lien rejouable', async () => {
    updateUserById.mockResolvedValueOnce({ error: { message: 'down' } });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(500);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(finishActivation).not.toHaveBeenCalled();
  });

  it('liaison a la session impossible: session refermee, erreur (echec ferme)', async () => {
    updateUserById.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({
      error: { message: 'down' },
    });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(500);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('journal: IP et navigateur de la personne qui active', async () => {
    const r = req({ token: TOKEN });
    r.headers.set('user-agent', 'Mozilla/5.0 Test');
    await POST(r);
    expect(finishActivation).toHaveBeenCalledWith('u-1', 'awa@jardin.test', {
      // Adresse reelle, pas la cle de comptage regroupee en /64.
      ipAddress: '2001:db8:1:2::abcd',
      userAgent: 'Mozilla/5.0 Test',
    });
  });

  it('une autre personne deja connectee: refus AUTRE_SESSION, sa session n est pas ecrasee', async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: 'super-admin' } } });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe('AUTRE_SESSION');
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('origine etrangere: refus CSRF, aucun appel', async () => {
    verifyOrigin.mockReturnValue(NextResponse.json({ error: 'Origine' }, { status: 403 }));
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(403);
    expect(ipCheck).not.toHaveBeenCalled();
    expect(prepareActivation).not.toHaveBeenCalled();
  });

  it('limite atteinte (IP puis jeton): 429, aucun appel Auth', async () => {
    ipCheck.mockResolvedValueOnce({ success: false });
    expect((await POST(req({ token: TOKEN }))).status).toBe(429);
    tokenCheck.mockResolvedValueOnce({ success: false });
    expect((await POST(req({ token: TOKEN }))).status).toBe(429);
    expect(prepareActivation).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ['LIEN_INVALIDE', 410],
    ['LIEN_REMPLACE', 410],
    ['DEJA_ACTIVE', 409],
  ])('%s: aucune session, aucun drapeau', async (reason, status) => {
    prepareActivation.mockResolvedValueOnce({ ok: false, reason });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(status);
    expect(((await res.json()) as { code: string }).code).toBe(reason);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(finishActivation).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('panne Redis du limiteur IP (fail-open, limit 0) en production: refus 429', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    ipCheck.mockResolvedValueOnce({ success: true, limit: 0, remaining: 0, reset: 0 });
    expect((await POST(req({ token: TOKEN }))).status).toBe(429);
    expect(tokenCheck).not.toHaveBeenCalled();
    expect(prepareActivation).not.toHaveBeenCalled();
    // Temoin: un vrai compteur (limit 120) laisse passer.
    ipCheck.mockResolvedValueOnce({ success: true, limit: 120, remaining: 119, reset: 0 });
    expect((await POST(req({ token: TOKEN }))).status).toBe(200);
  });

  it('hors production, limit 0 (dev sans Redis) laisse passer: la condition est bien sur la prod', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    ipCheck.mockResolvedValueOnce({ success: true, limit: 0, remaining: 0, reset: 0 });
    expect((await POST(req({ token: TOKEN }))).status).toBe(200);
    expect(prepareActivation).toHaveBeenCalled();
  });

  it('nettoyage en echec apres la session: drapeau pose quand meme, 200', async () => {
    finishActivation.mockRejectedValueOnce(new Error('reseau'));
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalled();
  });

  it('corps invalide: 400 sans appel', async () => {
    expect((await POST(req({ token: 'court' }))).status).toBe(400);
    expect(prepareActivation).not.toHaveBeenCalled();
  });

  it('verifyOtp en echec: nonce garde', async () => {
    verifyOtp.mockResolvedValueOnce({
      data: {},
      error: { message: 'expired', code: 'otp_expired' },
    });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(500);
    expect(finishActivation).not.toHaveBeenCalled();
  });
});

describe('GET /api/activation (compte affiche avant le mot de passe)', () => {
  const getReq = () => new Request('http://localhost/api/activation');

  it('session + drapeau activation du compte: adresse MASQUEE et restaurant, jamais l adresse entiere', async () => {
    getUser.mockResolvedValue({
      data: {
        user: {
          id: 'u-1',
          email: 'awa@jardin.test',
          app_metadata: { password_step: 'activation' },
        },
      },
    });
    activationAccount.mockImplementation(async (_id: string, email: string) => ({
      maskedEmail: maskEmail(email),
      restaurantName: 'Le Jardin',
    }));
    const res = await GET(getReq());
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toEqual({
      maskedEmail: 'a***@jardin.test',
      restaurantName: 'Le Jardin',
    });
    expect(text).not.toContain('awa@jardin.test');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('sans drapeau, ou drapeau de recuperation: 403, rien n est lu', async () => {
    getUser.mockResolvedValue({
      data: { user: { id: 'u-1', email: 'awa@jardin.test', app_metadata: {} } },
    });
    const refus = await GET(getReq());
    expect(refus.status).toBe(403);
    expect(refus.headers.get('cache-control')).toBe('no-store');
    getUser.mockResolvedValue({
      data: {
        user: {
          id: 'u-1',
          email: 'awa@jardin.test',
          app_metadata: { password_step: 'recovery' },
        },
      },
    });
    expect((await GET(getReq())).status).toBe(403);
    expect(activationAccount).not.toHaveBeenCalled();
  });
});

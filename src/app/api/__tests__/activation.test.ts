import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/**
 * POST /api/activation: CSRF, limites (fail-closed) AVANT tout appel Auth, puis
 * jeton Supabase invite consomme aussitot, marqueur d'activation pose.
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
  cookieGet,
} = vi.hoisted(() => ({
  verifyOrigin: vi.fn(),
  ipCheck: vi.fn(),
  tokenCheck: vi.fn(),
  prepareActivation: vi.fn(),
  finishActivation: vi.fn(),
  activationAccount: vi.fn(),
  verifyOtp: vi.fn(),
  getUser: vi.fn(),
  cookieGet: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/csrf', () => ({ verifyOrigin }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIp: () => '2001:db8:1:2::/64',
  getClientIpBrute: () => '2001:db8:1:2::abcd',
  invitationPublicIpLimiter: { check: ipCheck },
  invitationAcceptLimiter: { check: tokenCheck },
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { verifyOtp, getUser } }),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: cookieGet }) }));
vi.mock('@/services/platform-client.service', () => ({
  createPlatformClientService: () => ({ prepareActivation, finishActivation, activationAccount }),
}));

import { GET, POST } from '../activation/route';
import {
  ACTIVATION_MARKER_COOKIE,
  signActivationMarker,
  verifyActivationMarker,
} from '@/lib/auth/activation-token';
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
  getUser.mockResolvedValue({ data: { user: null } });
});

afterEach(() => vi.unstubAllEnvs());

describe('POST /api/activation', () => {
  it('active: verifyOtp invite, marqueur pose, nonce efface, suite = mot de passe', async () => {
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: '/reset-password?activation=1' });
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-123', type: 'invite' });
    expect(finishActivation).toHaveBeenCalledWith('u-1', 'awa@jardin.test', expect.any(Object));
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${ACTIVATION_MARKER_COOKIE}=`);
    expect(cookie.toLowerCase()).toContain('httponly');
    const marker = decodeURIComponent(
      cookie.split(`${ACTIVATION_MARKER_COOKIE}=`)[1].split(';')[0],
    );
    expect(verifyActivationMarker(marker)).toBe('u-1');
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
    expect(res.headers.get('set-cookie') ?? '').not.toContain(ACTIVATION_MARKER_COOKIE);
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
  ])('%s: aucune session, aucun marqueur', async (reason, status) => {
    prepareActivation.mockResolvedValueOnce({ ok: false, reason });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(status);
    expect(((await res.json()) as { code: string }).code).toBe(reason);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(finishActivation).not.toHaveBeenCalled();
    expect(res.headers.get('set-cookie') ?? '').not.toContain(ACTIVATION_MARKER_COOKIE);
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

  it('nettoyage en echec apres la session: marqueur pose quand meme, 200', async () => {
    finishActivation.mockRejectedValueOnce(new Error('reseau'));
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie') ?? '').toContain(`${ACTIVATION_MARKER_COOKIE}=`);
  });

  it('corps invalide: 400 sans appel', async () => {
    expect((await POST(req({ token: 'court' }))).status).toBe(400);
    expect(prepareActivation).not.toHaveBeenCalled();
  });

  it('verifyOtp en echec: pas de marqueur, nonce garde', async () => {
    verifyOtp.mockResolvedValueOnce({
      data: {},
      error: { message: 'expired', code: 'otp_expired' },
    });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(500);
    expect(finishActivation).not.toHaveBeenCalled();
    expect(res.headers.get('set-cookie') ?? '').not.toContain(ACTIVATION_MARKER_COOKIE);
  });
});

describe('GET /api/activation (compte affiche avant le mot de passe)', () => {
  const getReq = () => new Request('http://localhost/api/activation');

  it('session + marqueur du compte: adresse MASQUEE et restaurant, jamais l adresse entiere', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u-1', email: 'awa@jardin.test' } } });
    cookieGet.mockReturnValue({ value: signActivationMarker('u-1') });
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

  it('sans marqueur, ou marqueur d un autre compte: 403, rien n est lu', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u-1', email: 'awa@jardin.test' } } });
    cookieGet.mockReturnValue(undefined);
    const refus = await GET(getReq());
    expect(refus.status).toBe(403);
    expect(refus.headers.get('cache-control')).toBe('no-store');
    cookieGet.mockReturnValue({ value: signActivationMarker('autre') });
    expect((await GET(getReq())).status).toBe(403);
    expect(activationAccount).not.toHaveBeenCalled();
  });
});

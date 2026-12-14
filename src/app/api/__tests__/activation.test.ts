import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/**
 * POST /api/activation: CSRF, limites (fail-closed) AVANT tout appel Auth, puis
 * jeton Supabase invite consomme aussitot, marqueur d'activation pose.
 */

const { verifyOrigin, ipCheck, tokenCheck, prepareActivation, finishActivation, verifyOtp } =
  vi.hoisted(() => ({
    verifyOrigin: vi.fn(),
    ipCheck: vi.fn(),
    tokenCheck: vi.fn(),
    prepareActivation: vi.fn(),
    finishActivation: vi.fn(),
    verifyOtp: vi.fn(),
  }));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/csrf', () => ({ verifyOrigin }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIp: () => '203.0.113.7',
  invitationPublicIpLimiter: { check: ipCheck },
  invitationAcceptLimiter: { check: tokenCheck },
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { verifyOtp } }),
}));
vi.mock('@/services/platform-client.service', () => ({
  createPlatformClientService: () => ({ prepareActivation, finishActivation }),
}));

import { POST } from '../activation/route';
import { ACTIVATION_MARKER_COOKIE, verifyActivationMarker } from '@/lib/auth/activation-token';

const TOKEN = 'eyJ1c2VySWQiOiJ1LTEifQ.signature-de-test';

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
});

afterEach(() => vi.unstubAllEnvs());

describe('POST /api/activation', () => {
  it('active: verifyOtp invite, marqueur pose, nonce efface, suite = mot de passe', async () => {
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: '/reset-password?activation=1' });
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-123', type: 'invite' });
    expect(finishActivation).toHaveBeenCalledWith('u-1', 'awa@jardin.test');
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${ACTIVATION_MARKER_COOKIE}=`);
    expect(cookie.toLowerCase()).toContain('httponly');
    const marker = decodeURIComponent(
      cookie.split(`${ACTIVATION_MARKER_COOKIE}=`)[1].split(';')[0],
    );
    expect(verifyActivationMarker(marker)).toBe('u-1');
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

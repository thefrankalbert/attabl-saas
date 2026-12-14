import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** A-06: le marqueur de recuperation n'est pose qu'apres un jeton de recuperation valide. */

const verifyOtp = vi.fn();
const exchangeCodeForSession = vi.fn();

// hash-email.ts est marque server-only: sans ce mock, son import fait echouer la suite.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { verifyOtp, exchangeCodeForSession } }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/services/signup.service', () => ({ createSignupService: () => ({}) }));

import { GET, POST } from '../route';
import { RECOVERY_MARKER_COOKIE, verifyRecoveryMarker } from '@/lib/auth/recovery-marker';

const ORIGINAL = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Le formulaire de la page /auth/recovery, tel que le navigateur le poste. */
function postRecovery(fields: Record<string, string>): Request {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request('https://attabl.com/auth/callback', {
    method: 'POST',
    body,
    headers: { origin: 'https://attabl.com' },
  });
}

describe('POST /auth/callback (recovery)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-key';
  });
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = ORIGINAL;
  });

  it('pose un marqueur httpOnly lie au compte quand le jeton est valide', async () => {
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });

    const res = await POST(postRecovery({ token_hash: 'abc', type: 'recovery' }));

    expect(res.status).toBe(303);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc', type: 'recovery' });
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/reset-password');
    const cookie = res.cookies.get(RECOVERY_MARKER_COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(verifyRecoveryMarker(cookie?.value ?? '')).toBe('u-7');
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  });

  it('TEMOIN: aucun marqueur quand le jeton est invalide', async () => {
    verifyOtp.mockResolvedValue({ data: null, error: { message: 'expired' } });

    const res = await POST(postRecovery({ token_hash: 'abc', type: 'recovery' }));

    expect(new URL(res.headers.get('location') ?? '').searchParams.get('error')).toBe(
      'invalid_token',
    );
    expect(res.cookies.get(RECOVERY_MARKER_COOKIE)).toBeUndefined();
  });

  it('refuse un autre type que recovery, sans rien verifier', async () => {
    const res = await POST(postRecovery({ token_hash: 'abc', type: 'signup' }));

    expect(verifyOtp).not.toHaveBeenCalled();
    expect(new URL(res.headers.get('location') ?? '').searchParams.get('error')).toBe(
      'invalid_token',
    );
    expect(res.cookies.get(RECOVERY_MARKER_COOKIE)).toBeUndefined();
  });

  it('refuse un jeton absent ou demesure, sans rien verifier', async () => {
    await POST(postRecovery({ type: 'recovery' }));
    await POST(postRecovery({ token_hash: 'a'.repeat(257), type: 'recovery' }));
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});

// Audit securite du 2026-12-13 (L4-B5): ouvrir le lien ne consomme plus rien.
describe('GET /auth/callback (recovery)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ouvre la page intermediaire sans consommer le lien ni poser de marqueur', async () => {
    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

    expect(verifyOtp).not.toHaveBeenCalled();
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.pathname).toBe('/auth/recovery');
    expect(location.searchParams.get('token_hash')).toBe('abc');
    expect(res.cookies.get(RECOVERY_MARKER_COOKIE)).toBeUndefined();
  });

  it('un ?type=recovery ajoute a une URL OAuth ne mene pas a la reinitialisation', async () => {
    exchangeCodeForSession.mockResolvedValue({ data: { session: {} }, error: null });

    const res = await GET(new Request('https://attabl.com/auth/callback?code=xyz&type=recovery'));

    expect(new URL(res.headers.get('location') ?? '').pathname).not.toBe('/reset-password');
    expect(res.cookies.get(RECOVERY_MARKER_COOKIE)).toBeUndefined();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Lien de recuperation (POST du bouton de /auth/recovery): le drapeau serveur
 * password_step est pose APRES la verification du jeton, en echec ferme (pas de
 * drapeau = session refermee). Aucun cookie marqueur. Le GET ne consomme rien et
 * une connexion OAuth ne marque jamais le compte.
 */

const verifyOtp = vi.fn();
const exchangeCodeForSession = vi.fn();
const signOut = vi.fn();
const getClaims = vi.fn();
const updateUserById = vi.fn();
const fromAdminUsers = vi.fn();
const limiterCheck = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { verifyOtp, exchangeCodeForSession, signOut, getClaims },
    from: fromAdminUsers,
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ auth: { admin: { updateUserById } } }),
}));
vi.mock('@/services/signup.service', () => ({ createSignupService: () => ({}) }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIp: () => '203.0.113.7',
  invitationAcceptLimiter: { check: (key: string) => limiterCheck(key) },
}));

import { GET, POST } from '../route';

/** Le formulaire de la page /auth/recovery, tel que le navigateur le poste. */
function postRecovery(
  fields: Record<string, string>,
  origin: string = 'https://attabl.com',
): Request {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request('https://attabl.com/auth/callback', {
    method: 'POST',
    body,
    headers: { origin },
  });
}

const VALID = { token_hash: 'abc', type: 'recovery' };

describe('POST /auth/callback (recuperation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signOut.mockResolvedValue({ error: null });
    getClaims.mockResolvedValue({ data: { claims: { session_id: 'sess-9' } }, error: null });
    updateUserById.mockResolvedValue({ error: null });
    limiterCheck.mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: 0 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Audit du 2026-12-13, B-1. En NODE_ENV=test, verifyOrigin laisse tout
  // passer: on se place donc en production pour que la garde soit visible.
  it('refuse en 403 une origine tierce, sans rien verifier', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const res = await POST(postRecovery(VALID, 'https://evil.example'));

    expect(res.status).toBe(403);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('TEMOIN: la meme requete depuis l origine de l application passe', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });

    const res = await POST(postRecovery(VALID));

    expect(res.status).toBe(303);
    expect(verifyOtp).toHaveBeenCalledTimes(1);
  });

  // Audit du 2026-12-13, B-2: limite par IP, fail-closed, cle prefixee.
  it('limite refusee: aucun verifyOtp, ecran de lien invalide', async () => {
    limiterCheck.mockResolvedValue({ success: false, limit: 10, remaining: 0, reset: 0 });

    const res = await POST(postRecovery(VALID));

    expect(limiterCheck).toHaveBeenCalledWith('recovery:203.0.113.7');
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('jeton valide: drapeau recovery pose, redirection vers /reset-password, aucun cookie', async () => {
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });

    const res = await POST(postRecovery(VALID));

    expect(res.status).toBe(303);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc', type: 'recovery' });
    expect(updateUserById).toHaveBeenCalledWith('u-7', {
      app_metadata: expect.objectContaining({
        password_step: 'recovery',
        password_step_session: 'sess-9',
        password_step_at: expect.any(String),
      }),
    });
    expect(res.headers.get('location')).toBe('https://attabl.com/reset-password');
    expect(res.headers.get('set-cookie') ?? '').toBe('');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('echec de pose du drapeau: la session ouverte est refermee (echec ferme)', async () => {
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });
    updateUserById.mockResolvedValue({ error: { message: 'down' } });

    const res = await POST(postRecovery(VALID));

    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toBe(
      'https://attabl.com/reset-password?error=invalid_token',
    );
  });

  it('session illisible: aucun drapeau non lie, session refermee (echec ferme)', async () => {
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });
    getClaims.mockResolvedValue({ data: { claims: {} }, error: null });

    const res = await POST(postRecovery(VALID));

    expect(updateUserById).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('utilisateur absent de la reponse: pas de session conservee', async () => {
    verifyOtp.mockResolvedValue({ data: { user: null }, error: null });

    const res = await POST(postRecovery(VALID));

    expect(updateUserById).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('TEMOIN: jeton refuse, aucun drapeau', async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { message: 'expired', code: 'otp_expired' } });

    const res = await POST(postRecovery(VALID));

    expect(updateUserById).not.toHaveBeenCalled();
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('refuse un autre type que recovery, sans rien verifier', async () => {
    const res = await POST(postRecovery({ token_hash: 'abc', type: 'signup' }));

    expect(verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('refuse un jeton absent ou demesure, sans rien verifier', async () => {
    await POST(postRecovery({ type: 'recovery' }));
    await POST(postRecovery({ token_hash: 'a'.repeat(257), type: 'recovery' }));
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});

// Audit securite du 2026-12-13 (L4-B5): ouvrir le lien ne consomme plus rien.
describe('GET /auth/callback (recuperation)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ouvre la page intermediaire sans consommer le lien ni marquer le compte', async () => {
    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

    expect(verifyOtp).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
    const raw = res.headers.get('location') ?? '';
    const location = new URL(raw);
    expect(location.pathname).toBe('/auth/recovery');
    // Audit du 2026-12-13, M-1/I-1: le jeton n'est QUE dans le fragment.
    expect(location.search).toBe('');
    expect(raw).not.toContain('token_hash');
    expect(location.hash).toBe('#t=abc');
  });

  it('compte OAuth (code PKCE), meme avec type=recovery ajoute a la main: jamais marque', async () => {
    exchangeCodeForSession.mockResolvedValue({
      data: { session: null },
      error: { message: 'bad', code: 'x' },
    });

    await GET(new Request('https://attabl.com/auth/callback?code=pkce&type=recovery'));

    expect(updateUserById).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Lien de recuperation: le drapeau serveur password_step est pose APRES la
 * verification du jeton, en echec ferme (pas de drapeau = session refermee).
 * Aucun cookie marqueur. Une connexion OAuth ne marque jamais le compte.
 */

const verifyOtp = vi.fn();
const exchangeCodeForSession = vi.fn();
const signOut = vi.fn();
const getClaims = vi.fn();
const updateUserById = vi.fn();
const fromAdminUsers = vi.fn();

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

import { GET } from '../route';

describe('GET /auth/callback (recuperation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signOut.mockResolvedValue({ error: null });
    getClaims.mockResolvedValue({ data: { claims: { session_id: 'sess-9' } }, error: null });
    updateUserById.mockResolvedValue({ error: null });
  });

  it('jeton valide: drapeau recovery pose, redirection vers /reset-password, aucun cookie marqueur', async () => {
    verifyOtp.mockResolvedValue({ data: { user: { id: 'u-7' } }, error: null });

    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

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

    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toBe(
      'https://attabl.com/reset-password?error=invalid_token',
    );
  });

  it('utilisateur absent de la reponse: pas de session conservee', async () => {
    verifyOtp.mockResolvedValue({ data: { user: null }, error: null });

    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

    expect(updateUserById).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toContain('error=invalid_token');
  });

  it('jeton refuse: aucun drapeau', async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { message: 'expired', code: 'otp_expired' } });

    const res = await GET(
      new Request('https://attabl.com/auth/callback?token_hash=abc&type=recovery'),
    );

    expect(updateUserById).not.toHaveBeenCalled();
    expect(res.headers.get('location')).toContain('error=invalid_token');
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

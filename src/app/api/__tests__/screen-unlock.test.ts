import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Deverrouillage de l'ecran (test d'intrusion super administrateur, F1): le mot
 * de passe est verifie par un client SANS etat, dont la session de test est
 * revoquee en `local` seulement. La session en cours n'est jamais remplacee ni
 * fermee, et AUCUN budget de connexion n'est consomme.
 */

const h = vi.hoisted(() => ({
  session: { success: true, reset: 0 },
  compte: { success: true, reset: 0 },
  clesSession: [] as string[],
  user: { id: 'user-1', email: 'patron@exemple.test' } as null | { id: string; email: string },
  sessionId: 'sess-A' as string | undefined,
  mfaOk: true,
  origine: null as Response | null,
  signIn: vi.fn(),
  signOut: vi.fn(),
  signOutSession: vi.fn(),
  loginLimiter: vi.fn(),
}));

vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn(() => h.origine) }));
vi.mock('@/lib/rate-limit', () => ({
  unlockSessionLimiter: {
    check: vi.fn(async (k: string) => {
      h.clesSession.push(k);
      return h.session;
    }),
  },
  unlockCompteLimiter: { check: vi.fn(async () => h.compte) },
  // Les limiteurs de connexion ne doivent JAMAIS etre appeles par cette route.
  loginPaireLimiter: { check: h.loginLimiter },
  loginAdresseLimiter: { check: h.loginLimiter },
  loginCompteLimiter: { check: h.loginLimiter },
  loginAppareilLimiter: { check: h.loginLimiter },
  minutesAvantLiberation: () => 7,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn().mockResolvedValue((k: string) => k),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: h.user },
        error: h.user ? null : { message: 'no session' },
      }),
      getClaims: async () => ({ data: { claims: { session_id: h.sessionId } }, error: null }),
      // La session en cours ne doit JAMAIS etre touchee par cette route.
      signOut: h.signOutSession,
    },
  }),
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: vi.fn(async () => h.mfaOk),
  MFA_REQUIRED_CODE: 'MFA_REQUIRED',
}));
vi.mock('@/lib/supabase/stateless', () => ({
  createStatelessClient: () => ({ auth: { signInWithPassword: h.signIn, signOut: h.signOut } }),
}));

import { POST } from '../screen-unlock/route';
import { logger } from '@/lib/logger';

function requete(corps: unknown = { password: 'motdepasse' }, brut?: string): Request {
  return new Request('http://localhost:3000/api/screen-unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
    body: brut ?? JSON.stringify(corps),
  });
}

describe('POST /api/screen-unlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.session = { success: true, reset: 0 };
    h.compte = { success: true, reset: 0 };
    h.clesSession = [];
    h.user = { id: 'user-1', email: 'patron@exemple.test' };
    h.sessionId = 'sess-A';
    h.mfaOk = true;
    h.origine = null;
    h.signIn.mockResolvedValue({ data: { session: {} }, error: null });
    h.signOut.mockResolvedValue({ error: null });
  });

  it('mot de passe juste: 200, session de test revoquee avec scope local, session en cours intacte', async () => {
    const res = await POST(requete());
    expect(res.status).toBe(200);
    expect(h.signIn).toHaveBeenCalledWith({
      email: 'patron@exemple.test',
      password: 'motdepasse',
    });
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(h.signOutSession).not.toHaveBeenCalled();
  });

  it('aucun budget de connexion consomme, budget propre par (compte, session)', async () => {
    await POST(requete());
    expect(h.loginLimiter).not.toHaveBeenCalled();
    expect(h.clesSession).toEqual(['user-1:sess-A']);
  });

  it('l adresse verifiee vient de la session, jamais du corps', async () => {
    await POST(requete({ password: 'x', email: 'autre@exemple.test' }));
    expect(h.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'patron@exemple.test' }),
    );
  });

  it('jeton Turnstile transmis a Supabase en options.captchaToken', async () => {
    await POST(requete({ password: 'x', captchaToken: 'jeton' }));
    expect(h.signIn).toHaveBeenCalledWith({
      email: 'patron@exemple.test',
      password: 'x',
      options: { captchaToken: 'jeton' },
    });
  });

  it('mauvais mot de passe: 401 sans code, aucune revocation a faire', async () => {
    h.signIn.mockResolvedValue({ data: {}, error: { code: 'invalid_credentials' } });
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code?: string }).code).toBeUndefined();
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.signOutSession).not.toHaveBeenCalled();
  });

  it('captcha refuse par le serveur Auth: 400 code captcha_failed', async () => {
    h.signIn.mockResolvedValue({ data: {}, error: { code: 'captcha_failed' } });
    const res = await POST(requete());
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('captcha_failed');
  });

  it('autre erreur du serveur Auth: 401 journalisee', async () => {
    h.signIn.mockResolvedValue({ data: {}, error: { code: 'unexpected_failure' } });
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(logger.error).toHaveBeenCalled();
  });

  it('sans session: 401 code session_expiree, aucun mot de passe teste', async () => {
    h.user = null;
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe('session_expiree');
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('session sans identifiant lisible: session_expiree', async () => {
    h.sessionId = undefined;
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe('session_expiree');
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('origine refusee: reponse du garde, rien d autre', async () => {
    h.origine = new Response('interdit', { status: 403 });
    const res = await POST(requete());
    expect(res.status).toBe(403);
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('corps invalide: 400, aucun mot de passe teste, aucun budget consomme', async () => {
    const res = await POST(requete({ pas: 'de mot de passe' }));
    expect(res.status).toBe(400);
    expect(h.clesSession).toEqual([]);
    expect(h.signIn).not.toHaveBeenCalled();
    const res2 = await POST(requete(undefined, 'pas du json'));
    expect(res2.status).toBe(400);
  });

  it('budget de session epuise: 429 avec Retry-After, aucun mot de passe teste', async () => {
    h.session = { success: false, reset: 0 };
    const res = await POST(requete());
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('420');
    expect(((await res.json()) as { error: string }).error).toBe('rateLimitedMinutes');
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('budget de compte epuise: 429, aucun mot de passe teste', async () => {
    h.compte = { success: false, reset: 0 };
    const res = await POST(requete());
    expect(res.status).toBe(429);
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('session aal1 d un compte avec facteur: 403 MFA_REQUIRED, aucun mot de passe teste', async () => {
    h.mfaOk = false;
    const res = await POST(requete());
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string; error: string }).error).toBe('mfaRequired');
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('echec de la revocation locale: journalise, le deverrouillage reussit', async () => {
    h.signOut.mockResolvedValue({ error: { name: 'AuthError' } });
    const res = await POST(requete());
    expect(res.status).toBe(200);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('panne inattendue: 500 journalisee', async () => {
    h.signIn.mockRejectedValue(new Error('reseau'));
    const res = await POST(requete());
    expect(res.status).toBe(500);
    expect(logger.error).toHaveBeenCalled();
  });
});

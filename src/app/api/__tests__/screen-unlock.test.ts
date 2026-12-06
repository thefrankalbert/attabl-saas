import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';

/**
 * Deverrouillage de l'ecran (test d'intrusion super administrateur, F1): le mot
 * de passe est verifie par un client SANS etat, dont la session de test est
 * revoquee en `local` seulement. La session en cours n'est jamais remplacee ni
 * fermee.
 */

const h = vi.hoisted(() => ({
  compte: { success: true, reset: 0 },
  appareil: { success: true, reset: 0 },
  paire: { success: true, reset: 0 },
  user: { id: 'user-1', email: 'patron@exemple.test' } as null | { id: string; email: string },
  signIn: vi.fn(),
  signOut: vi.fn(),
  signOutSession: vi.fn(),
  mfaOk: true,
}));

vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn().mockReturnValue(null) }));
vi.mock('@/lib/rate-limit', () => ({
  loginPaireLimiter: { check: vi.fn(async () => h.paire) },
  loginAdresseLimiter: { check: vi.fn(async () => ({ success: true, reset: 0 })) },
  loginCompteLimiter: { check: vi.fn(async () => h.compte) },
  loginAppareilLimiter: { check: vi.fn(async () => h.appareil) },
  getClientIpBrute: vi.fn().mockReturnValue('127.0.0.1'),
  grouperAdresse: (ip: string) => ip,
  cleCompte: (email: string) =>
    createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32),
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
      // La session en cours ne doit JAMAIS etre touchee par cette route.
      signOut: h.signOutSession,
    },
  }),
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: vi.fn(async () => h.mfaOk),
  MFA_REQUIRED_CODE: 'mfa_required',
  MFA_REQUIRED_MESSAGE: 'mfa requise',
}));
vi.mock('@/lib/supabase/stateless', () => ({
  createStatelessClient: () => ({ auth: { signInWithPassword: h.signIn, signOut: h.signOut } }),
}));

import { POST } from '../screen-unlock/route';

function requete(corps: unknown = { password: 'motdepasse' }): Request {
  return new Request('http://localhost:3000/api/screen-unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
    body: JSON.stringify(corps),
  });
}

describe('POST /api/screen-unlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'cle-de-test-service-role';
    h.compte = { success: true, reset: 0 };
    h.appareil = { success: true, reset: 0 };
    h.paire = { success: true, reset: 0 };
    h.user = { id: 'user-1', email: 'patron@exemple.test' };
    h.mfaOk = true;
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

  it('mauvais mot de passe: 401, aucune revocation a faire', async () => {
    h.signIn.mockResolvedValue({ data: {}, error: { code: 'invalid_credentials' } });
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.signOutSession).not.toHaveBeenCalled();
  });

  it('sans session: 401, aucun mot de passe teste', async () => {
    h.user = null;
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('budget du compte epuise sans marque: 429, aucun mot de passe teste (meme decision que /api/login)', async () => {
    h.compte = { success: false, reset: 0 };
    const res = await POST(requete());
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe('loginRestricted');
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('limite du couple epuisee: 429, aucun mot de passe teste', async () => {
    h.paire = { success: false, reset: 0 };
    const res = await POST(requete());
    expect(res.status).toBe(429);
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it('session aal1 d un compte avec facteur: 403, aucun mot de passe teste', async () => {
    h.mfaOk = false;
    const res = await POST(requete());
    expect(res.status).toBe(403);
    expect(h.signIn).not.toHaveBeenCalled();
  });
});

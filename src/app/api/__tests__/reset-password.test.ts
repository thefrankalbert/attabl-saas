import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * A-06: le serveur change le mot de passe seulement tant que le drapeau serveur
 * app_metadata.password_step est present sur le compte (lu sur getUser(), jamais
 * dans un cookie), ET, en recuperation, quand l'adresse du compte est retapee.
 * Le drapeau est retire apres un changement reussi, et seulement dans ce cas.
 */

const getUser = vi.fn();
const updateUser = vi.fn();
const signOut = vi.fn();
const getClaims = vi.fn();
const updateUserById = vi.fn();
const limiterCheck = vi.fn();

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/csrf', () => ({ verifyOrigin: () => null }));
vi.mock('@/lib/rate-limit', () => ({
  forgotPasswordAdresseLimiter: { check: (...a: unknown[]) => limiterCheck(...a) },
  getClientIp: () => '203.0.113.7',
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    auth: { admin: { updateUserById: (...a: unknown[]) => updateUserById(...a) } },
  }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: (...a: unknown[]) => getUser(...a),
      updateUser: (...a: unknown[]) => updateUser(...a),
      signOut: (...a: unknown[]) => signOut(...a),
      getClaims: (...a: unknown[]) => getClaims(...a),
    },
  }),
}));

import { POST } from '../reset-password/route';

function req(body: unknown): Request {
  return new Request('http://localhost/api/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const VALID = { accountEmail: 'titulaire@resto.test', password: 'MotDePasse-Solide-1' };

const CLEARED = {
  app_metadata: { password_step: null, password_step_session: null, password_step_at: null },
};
const HOUR = 60 * 60 * 1000;
/** Drapeau pose par le lien: lie a la session `sess-lien`, a l'instant (ou il y a `ageMs`). */
function userWith(step?: string, over: Record<string, unknown> = {}, ageMs = 1000) {
  return {
    data: {
      user: {
        id: 'u-1',
        email: 'titulaire@resto.test',
        app_metadata: step
          ? {
              password_step: step,
              password_step_session: 'sess-lien',
              password_step_at: new Date(Date.now() - ageMs).toISOString(),
              ...over,
            }
          : {},
      },
    },
  };
}
const sessionIs = (id: string) =>
  getClaims.mockResolvedValue({ data: { claims: { session_id: id } }, error: null });

describe('POST /api/reset-password (A-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limiterCheck.mockResolvedValue({ success: true });
    getUser.mockResolvedValue(userWith('recovery'));
    sessionIs('sess-lien');
    updateUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({ error: null });
    updateUserById.mockResolvedValue({ error: null });
  });

  it('change le mot de passe puis retire le drapeau (recuperation, bonne adresse)', async () => {
    const res = await POST(req({ ...VALID, accountEmail: ' Titulaire@Resto.test ' }));

    expect(res.status).toBe(200);
    expect(updateUser).toHaveBeenCalledWith({ password: VALID.password });
    expect(updateUserById).toHaveBeenCalledWith('u-1', CLEARED);
    // K6.29: une session volee ne survit pas a la reinitialisation.
    expect(signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('reste un succes si la fermeture des autres sessions echoue (mot de passe deja change)', async () => {
    signOut.mockResolvedValue({ error: { message: 'network' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(200);
    expect(signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('ne retire PAS le drapeau et ne ferme aucune session quand le changement echoue', async () => {
    updateUser.mockResolvedValue({ error: { code: 'weak_password', message: 'weak' } });

    await POST(req(VALID));

    expect(signOut).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('mot de passe pirate (weak_password + pwned): 400 WEAK_PASSWORD pwned, drapeau conserve', async () => {
    updateUser.mockResolvedValue({
      error: { code: 'weak_password', message: 'weak', reasons: ['pwned'] },
    });

    const res = await POST(req(VALID));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: 'WEAK_PASSWORD', pwned: true });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('weak_password sans pwned: 400 WEAK_PASSWORD, pwned faux', async () => {
    updateUser.mockResolvedValue({
      error: { code: 'weak_password', message: 'weak', reasons: ['length'] },
    });

    const res = await POST(req(VALID));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: 'WEAK_PASSWORD', pwned: false });
  });

  it('temoin negatif: une autre panne de updateUser reste GENERIC (500)', async () => {
    updateUser.mockResolvedValue({ error: { code: 'unexpected_failure', message: 'boom' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ code: 'GENERIC' });
  });

  it('drapeau impossible a retirer: erreur 500, la personne reessaie', async () => {
    updateUserById.mockResolvedValue({ error: { message: 'down' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(500);
  });

  it('retrait rate puis nouvelle tentative: SAME_PASSWORD avec drapeau encore la = drapeau retire, succes', async () => {
    updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'same' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith('u-1', CLEARED);
  });

  it('SAME_PASSWORD et retrait toujours impossible: reste SAME_PASSWORD (400)', async () => {
    updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'same' } });
    updateUserById.mockResolvedValue({ error: { message: 'down' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('SAME_PASSWORD');
  });

  it('refuse une mauvaise adresse: deconnexion locale, drapeau conserve, rien ne change', async () => {
    const res = await POST(req({ ...VALID, accountEmail: 'victime@autre.test' }));

    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('EMAIL_MISMATCH');
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('refuse une session ordinaire, sans drapeau', async () => {
    getUser.mockResolvedValue(userWith());

    const res = await POST(req(VALID));

    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('NO_RECOVERY');
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('refuse sans session (401)', async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(401);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('refuse un corps invalide et respecte la limite de debit', async () => {
    expect((await POST(req({ accountEmail: 'x' }))).status).toBe(400);
    limiterCheck.mockResolvedValue({ success: false });
    expect((await POST(req(VALID))).status).toBe(429);
    expect(updateUser).not.toHaveBeenCalled();
  });

  describe('dispense liee a la session du lien (password_step_session, 1 h)', () => {
    it('temoin positif: meme session, moins d 1 h: changement accepte', async () => {
      const res = await POST(req(VALID));
      expect(res.status).toBe(200);
      expect(updateUser).toHaveBeenCalledTimes(1);
    });

    it('autre session du compte (appareil vole): refus, rien ne change, drapeau conserve', async () => {
      sessionIs('sess-voleur');
      const res = await POST(req(VALID));
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe('NO_RECOVERY');
      expect(updateUser).not.toHaveBeenCalled();
      expect(updateUserById).not.toHaveBeenCalled();
    });

    it('pose de plus d 1 h: refus meme pour la bonne session', async () => {
      getUser.mockResolvedValue(userWith('recovery', {}, HOUR + 1000));
      const res = await POST(req(VALID));
      expect(res.status).toBe(403);
      expect(updateUser).not.toHaveBeenCalled();
    });

    it('ancien format sans session memorisee: refus', async () => {
      getUser.mockResolvedValue(
        userWith('recovery', { password_step_session: undefined, password_step_at: undefined }),
      );
      const res = await POST(req(VALID));
      expect(res.status).toBe(403);
      expect(updateUser).not.toHaveBeenCalled();
    });

    it('session illisible (getClaims en echec): refus', async () => {
      getClaims.mockResolvedValue({ data: null, error: { message: 'x' } });
      const res = await POST(req(VALID));
      expect(res.status).toBe(403);
      expect(updateUser).not.toHaveBeenCalled();
    });

    it('nouvelle pose par un nouveau lien: la nouvelle session obtient la dispense', async () => {
      getUser.mockResolvedValue(userWith('recovery', { password_step_session: 'sess-neuve' }));
      sessionIs('sess-neuve');
      expect((await POST(req(VALID))).status).toBe(200);
    });
  });

  describe('mode activation (client cree par la console, D3)', () => {
    it('drapeau activation: mot de passe choisi SANS retaper l adresse, drapeau retire', async () => {
      getUser.mockResolvedValue(userWith('activation'));
      const res = await POST(req({ password: VALID.password }));
      expect(res.status).toBe(200);
      expect(updateUser).toHaveBeenCalledWith({ password: VALID.password });
      expect(updateUserById).toHaveBeenCalledWith('u-1', CLEARED);
    });

    it('temoin: drapeau de recuperation sans adresse retapee est refuse (400)', async () => {
      const res = await POST(req({ password: VALID.password }));
      expect(res.status).toBe(400);
      expect(updateUser).not.toHaveBeenCalled();
    });

    it('sans drapeau, meme sans adresse: NO_RECOVERY', async () => {
      getUser.mockResolvedValue(userWith());
      const res = await POST(req({ password: VALID.password }));
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe('NO_RECOVERY');
      expect(updateUser).not.toHaveBeenCalled();
    });

    it('une valeur inconnue du drapeau ne vaut rien', async () => {
      getUser.mockResolvedValue(userWith('autre'));
      const res = await POST(req({ password: VALID.password }));
      expect(res.status).toBe(403);
      expect(updateUser).not.toHaveBeenCalled();
    });
  });

  it('signale un mot de passe identique a l ancien', async () => {
    updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'same' } });
    updateUserById.mockResolvedValue({ error: { message: 'down' } });

    const res = await POST(req(VALID));

    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('SAME_PASSWORD');
  });
});

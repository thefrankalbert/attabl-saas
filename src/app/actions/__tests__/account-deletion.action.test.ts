import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceError } from '@/services/errors';

// Apres une suppression reussie, la redirection DOIT etre faite par le serveur
// vers /login?deleted=true: sinon la reponse de l'action re-rend la page admin,
// dont le layout (plus de session, ou restaurant ferme) renvoie vers /login
// SANS le bandeau de confirmation (constate au banc local le 2026-11-17).

const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const signOut = vi.fn(async () => ({ error: null }));
const closeOwnerRestaurant = vi.fn();
const deleteStaffAccount = vi.fn();
let headerSlug: string | null = 'alpha';
type FakeUser = { id: string; email?: string; app_metadata: Record<string, unknown> };
const userAvecMotDePasse: FakeUser = {
  id: 'u-1',
  email: 'a@x.test',
  app_metadata: { provider: 'email', providers: ['email'] },
};
let currentUser: FakeUser = userAvecMotDePasse;
let amr: unknown = undefined;
let limiterOk = true;
const verifyAccountPassword = vi.fn();

vi.mock('next/navigation', () => ({ redirect: (url: string) => redirect(url) }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(headerSlug ? { 'x-tenant-slug': headerSlug } : {}),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: currentUser }, error: null }),
      getClaims: async () => ({ data: { claims: { amr } }, error: null }),
      signOut,
    },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/stripe/server', () => ({ stripe: {} }));
vi.mock('@/lib/rate-limit', () => ({
  adminResetLimiter: { check: async () => ({ success: limiterOk }) },
}));
vi.mock('@/lib/auth/verify-account-password', () => ({
  verifyAccountPassword: (...args: unknown[]) => verifyAccountPassword(...args),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/services/account-deletion.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/account-deletion.service')>()),
  createAccountDeletionService: () => ({ closeOwnerRestaurant, deleteStaffAccount }),
}));

const { actionDeleteOwnerAccount, actionDeleteStaffAccount } = await import('../account-deletion');

describe('account deletion actions', () => {
  beforeEach(() => {
    redirect.mockClear();
    signOut.mockClear();
    closeOwnerRestaurant.mockReset();
    deleteStaffAccount.mockReset();
    headerSlug = 'alpha';
    currentUser = userAvecMotDePasse;
    amr = undefined;
    limiterOk = true;
    verifyAccountPassword.mockReset();
    verifyAccountPassword.mockResolvedValue({ ok: true });
  });

  it('owner: signs out then redirects server-side to /login?deleted=true', async () => {
    closeOwnerRestaurant.mockResolvedValue({ alreadyClosed: false });
    await expect(
      actionDeleteOwnerAccount({ confirmation: 'Chez alpha', password: 'secret' }),
    ).rejects.toThrow(/NEXT_REDIRECT:.*\/login\?deleted=true$/);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('staff: same redirect, even without a tenant (e.g. from /unauthorized)', async () => {
    headerSlug = null;
    deleteStaffAccount.mockResolvedValue(undefined);
    await expect(
      actionDeleteStaffAccount({ confirmation: 'SUPPRIMER', password: 'secret' }),
    ).rejects.toThrow(/NEXT_REDIRECT:.*\/login\?deleted=true$/);
    expect(deleteStaffAccount).toHaveBeenCalledWith({
      userId: 'u-1',
      confirmation: 'SUPPRIMER',
      channel: 'web',
    });
    // La revocation Apple n'existe que sur le canal iOS.
    expect(deleteStaffAccount.mock.calls[0][0]).not.toHaveProperty('avantEffacement');
  });

  it('failure: returns an error code, no sign-out, no redirect', async () => {
    deleteStaffAccount.mockRejectedValue(new ServiceError('x', 'VALIDATION'));
    const res = await actionDeleteStaffAccount({ confirmation: 'oops', password: 'secret' });
    expect(res).toEqual({ success: false, error: 'mismatch' });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  // Audit securite du 2026-12-13 (L2-B6): fermer un restaurant ou un compte
  // redemande le mot de passe, verifie comme au deverrouillage de l'ecran.
  describe('preuve d identite avant la fermeture', () => {
    it('verifie le mot de passe avec l adresse de la session et le jeton Turnstile', async () => {
      closeOwnerRestaurant.mockResolvedValue({ alreadyClosed: false });
      await expect(
        actionDeleteOwnerAccount({
          confirmation: 'Chez alpha',
          password: 'secret',
          captchaToken: 'jeton',
          email: 'autre@x.test',
        }),
      ).rejects.toThrow(/NEXT_REDIRECT/);
      expect(verifyAccountPassword).toHaveBeenCalledWith({
        email: 'a@x.test',
        password: 'secret',
        captchaToken: 'jeton',
      });
    });

    it.each([
      ['owner', actionDeleteOwnerAccount, 'Chez alpha'],
      ['staff', actionDeleteStaffAccount, 'SUPPRIMER'],
    ] as const)('%s sans mot de passe: refus, rien n est ferme', async (_k, action, conf) => {
      const res = await action({ confirmation: conf });
      expect(res).toEqual({ success: false, error: 'wrongPassword' });
      expect(verifyAccountPassword).not.toHaveBeenCalled();
      expect(closeOwnerRestaurant).not.toHaveBeenCalled();
      expect(deleteStaffAccount).not.toHaveBeenCalled();
    });

    it('mauvais mot de passe: wrongPassword, restaurant intact', async () => {
      verifyAccountPassword.mockResolvedValue({ ok: false, code: 'invalid_credentials' });
      const res = await actionDeleteOwnerAccount({ confirmation: 'Chez alpha', password: 'x' });
      expect(res).toEqual({ success: false, error: 'wrongPassword' });
      expect(closeOwnerRestaurant).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it('captcha refuse par le serveur Auth: captchaFailed', async () => {
      verifyAccountPassword.mockResolvedValue({ ok: false, code: 'captcha_failed' });
      const res = await actionDeleteStaffAccount({ confirmation: 'SUPPRIMER', password: 'x' });
      expect(res).toEqual({ success: false, error: 'captchaFailed' });
      expect(deleteStaffAccount).not.toHaveBeenCalled();
    });

    it('autre erreur Auth: failed, rien n est ferme', async () => {
      verifyAccountPassword.mockResolvedValue({ ok: false, code: 'error', cause: new Error('x') });
      const res = await actionDeleteOwnerAccount({ confirmation: 'Chez alpha', password: 'x' });
      expect(res).toEqual({ success: false, error: 'failed' });
      expect(closeOwnerRestaurant).not.toHaveBeenCalled();
    });

    it('budget epuise: aucun mot de passe teste', async () => {
      limiterOk = false;
      const res = await actionDeleteOwnerAccount({ confirmation: 'Chez alpha', password: 'x' });
      expect(res).toEqual({ success: false, error: 'rateLimited' });
      expect(verifyAccountPassword).not.toHaveBeenCalled();
    });

    describe('compte Google, sans mot de passe', () => {
      const userGoogle: FakeUser = {
        id: 'u-1',
        email: 'a@x.test',
        app_metadata: { provider: 'google', providers: ['google'] },
      };
      const ilYa = (secondes: number) => Math.floor(Date.now() / 1000) - secondes;

      it('connexion de moins de 10 minutes: la fermeture passe', async () => {
        currentUser = userGoogle;
        amr = [{ method: 'oauth', timestamp: ilYa(60) }];
        closeOwnerRestaurant.mockResolvedValue({ alreadyClosed: false });
        await expect(actionDeleteOwnerAccount({ confirmation: 'Chez alpha' })).rejects.toThrow(
          /NEXT_REDIRECT/,
        );
        expect(verifyAccountPassword).not.toHaveBeenCalled();
      });

      it('connexion ancienne: reauthRequired, rien n est ferme', async () => {
        currentUser = userGoogle;
        amr = [{ method: 'oauth', timestamp: ilYa(3600) }];
        const res = await actionDeleteOwnerAccount({ confirmation: 'Chez alpha' });
        expect(res).toEqual({ success: false, error: 'reauthRequired' });
        expect(closeOwnerRestaurant).not.toHaveBeenCalled();
      });

      it('jeton sans date de connexion: reauthRequired', async () => {
        currentUser = userGoogle;
        amr = ['oauth'];
        const res = await actionDeleteStaffAccount({ confirmation: 'SUPPRIMER' });
        expect(res).toEqual({ success: false, error: 'reauthRequired' });
        expect(deleteStaffAccount).not.toHaveBeenCalled();
      });
    });
  });
});

import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Mot de passe a definir apres un lien "mot de passe oublie" ou d'activation:
 * l'etat est le drapeau serveur app_metadata.password_step (lu sur getUser()),
 * jamais un cookie. Les temoins "navigateur rouvert" sont donc des appels sans
 * AUCUN cookie, avec le drapeau encore present.
 */

const { mockGetUser, redirectMock } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: redirectMock }));
vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve({ get: () => null })),
  // Aucun cookie du tout: l'etat ne depend d'aucun cookie.
  cookies: vi.fn(() => Promise.resolve({ get: () => undefined })),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => Promise.resolve({ auth: { getUser: mockGetUser } })),
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { AuthError, getAuthenticatedUser } from '../get-session';
import { isMfaLevelSatisfied, isMfaSatisfied } from '../mfa-assurance';
import { enforcePasswordStepDone } from '../mfa-guard';
import {
  PASSWORD_STEP_GRANT_MS,
  passwordStepGrantsSession,
  pendingPasswordStep,
  setPasswordStep,
} from '../password-step';

const base = { id: 'u-1', email: 'titulaire@resto.test', factors: [] };
const flagged = (step: string) => ({ ...base, app_metadata: { password_step: step } });

describe('pendingPasswordStep', () => {
  it('lit recovery et activation, ignore tout le reste', () => {
    expect(pendingPasswordStep(flagged('recovery'))).toBe('recovery');
    expect(pendingPasswordStep(flagged('activation'))).toBe('activation');
    expect(pendingPasswordStep(flagged('autre'))).toBeNull();
    expect(pendingPasswordStep({ app_metadata: { password_step: null } })).toBeNull();
    expect(pendingPasswordStep({ app_metadata: {} })).toBeNull();
    expect(pendingPasswordStep({})).toBeNull();
    expect(pendingPasswordStep(null)).toBeNull();
  });
});

describe('setPasswordStep', () => {
  it('pose et retire le drapeau avec une mise a jour fusionnee de app_metadata', async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const admin = { auth: { admin: { updateUserById } } } as never;
    expect(await setPasswordStep(admin, 'u-1', 'recovery')).toBe(true);
    expect(updateUserById).toHaveBeenCalledWith('u-1', {
      app_metadata: {
        password_step: 'recovery',
        password_step_session: null,
        password_step_at: expect.any(String),
      },
    });
    expect(await setPasswordStep(admin, 'u-1', null)).toBe(true);
    // Retrait: drapeau, session et heure partent ENSEMBLE.
    expect(updateUserById).toHaveBeenLastCalledWith('u-1', {
      app_metadata: { password_step: null, password_step_session: null, password_step_at: null },
    });
  });

  it('echec (erreur ou exception): faux, pour que l appelant ferme', async () => {
    const err = { auth: { admin: { updateUserById: vi.fn().mockResolvedValue({ error: {} }) } } };
    const boom = {
      auth: { admin: { updateUserById: vi.fn().mockRejectedValue(new Error('down')) } },
    };
    expect(await setPasswordStep(err as never, 'u-1', 'recovery')).toBe(false);
    expect(await setPasswordStep(boom as never, 'u-1', 'recovery')).toBe(false);
  });
});

describe('garde des actions et API (getAuthenticatedUser)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('navigateur rouvert (aucun cookie) mais drapeau encore la: refus 403 password_reset_required', async () => {
    mockGetUser.mockResolvedValue({ data: { user: flagged('recovery') }, error: null });
    const err = await getAuthenticatedUser().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect((err as AuthError).status).toBe(403);
    expect((err as AuthError).code).toBe('password_reset_required');
  });

  it('activation: meme refus', async () => {
    mockGetUser.mockResolvedValue({ data: { user: flagged('activation') }, error: null });
    await expect(getAuthenticatedUser()).rejects.toMatchObject({
      code: 'password_reset_required',
    });
  });

  it('temoin: sans drapeau (ou apres le changement de mot de passe), acces normal', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { ...base, app_metadata: {} } }, error: null });
    await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
  });

  it('temoin: un compte OAuth jamais marque passe', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { ...base, app_metadata: { provider: 'google', providers: ['google'] } } },
      error: null,
    });
    await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
  });
});

describe('point central des ~30 entrees (isMfaSatisfied)', () => {
  const supabase = { auth: {} } as never;

  it('drapeau present: refuse, meme sans facteur', async () => {
    expect(await isMfaSatisfied(supabase, flagged('recovery'))).toBe(false);
    expect(await isMfaSatisfied(supabase, flagged('activation'))).toBe(false);
  });

  it('temoin: sans drapeau et sans facteur, passe', async () => {
    expect(await isMfaSatisfied(supabase, { ...base, app_metadata: {} })).toBe(true);
  });

  it('isMfaLevelSatisfied (reservee a /api/reset-password) ne regarde pas le drapeau', async () => {
    expect(await isMfaLevelSatisfied(supabase, flagged('recovery'))).toBe(true);
  });
});

describe('garde de page', () => {
  beforeEach(() => vi.clearAllMocks());

  it('recuperation: redirige vers /reset-password', () => {
    expect(() => enforcePasswordStepDone(flagged('recovery'))).toThrow(
      /REDIRECT:.*\/reset-password$/,
    );
  });

  it('activation: redirige vers /reset-password?activation=1', () => {
    expect(() => enforcePasswordStepDone(flagged('activation'))).toThrow(
      /REDIRECT:.*\/reset-password\?activation=1$/,
    );
  });

  it('temoin: sans drapeau, aucune redirection', () => {
    expect(() => enforcePasswordStepDone({ app_metadata: {} })).not.toThrow();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('chaque shell protege appelle la garde de page (cablage)', () => {
    const shells = [
      'src/app/sites/[site]/admin/layout.tsx',
      'src/app/admin/platform/page.tsx',
      'src/app/admin/platform/retours-beta/page.tsx',
      'src/app/admin/tenants/page.tsx',
      'src/app/onboarding/layout.tsx',
    ];
    for (const f of shells) {
      expect(readFileSync(f, 'utf8'), f).toContain('enforcePasswordStepDone(user)');
    }
  });
});

describe('passwordStepGrantsSession (dispense liee a la session du lien)', () => {
  const NOW = Date.parse('2026-12-18T12:00:00Z');
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const user = (over: Record<string, unknown> = {}) => ({
    app_metadata: {
      password_step: 'recovery',
      password_step_session: 'sess-A',
      password_step_at: ago(60_000),
      ...over,
    },
  });

  it('temoin positif: meme session, moins d 1 h', () => {
    expect(passwordStepGrantsSession(user(), 'sess-A', NOW)).toBe(true);
  });
  it('temoin negatif: autre session du compte', () => {
    expect(passwordStepGrantsSession(user(), 'sess-B', NOW)).toBe(false);
    expect(passwordStepGrantsSession(user(), '', NOW)).toBe(false);
  });
  it('temoin negatif: pose de plus d 1 h', () => {
    const vieux = user({ password_step_at: ago(PASSWORD_STEP_GRANT_MS + 1) });
    expect(passwordStepGrantsSession(vieux, 'sess-A', NOW)).toBe(false);
  });
  it('temoin negatif: ancien format sans session ni heure', () => {
    const ancien = { app_metadata: { password_step: 'recovery' } };
    expect(passwordStepGrantsSession(ancien, 'sess-A', NOW)).toBe(false);
  });
  it('temoin negatif: pas de drapeau, ou heure illisible', () => {
    expect(passwordStepGrantsSession({ app_metadata: {} }, 'sess-A', NOW)).toBe(false);
    expect(passwordStepGrantsSession(user({ password_step_at: 'x' }), 'sess-A', NOW)).toBe(false);
  });
  it('nouvelle pose: la nouvelle session obtient la dispense, l ancienne la perd', () => {
    const reposee = user({ password_step_session: 'sess-C', password_step_at: ago(1000) });
    expect(passwordStepGrantsSession(reposee, 'sess-C', NOW)).toBe(true);
    expect(passwordStepGrantsSession(reposee, 'sess-A', NOW)).toBe(false);
  });
});

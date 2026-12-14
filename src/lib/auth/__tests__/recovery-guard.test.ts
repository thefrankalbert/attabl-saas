import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Session ouverte par un lien "mot de passe oublie": tant que le mot de passe
 * n'est pas change (marqueur valide, signe pour CE compte), les pages protegees
 * renvoient vers /reset-password et les actions/API sont refusees (403
 * password_reset_required).
 */

const { cookieValue, activationValue, mockGetUser, redirectMock } = vi.hoisted(() => ({
  cookieValue: { current: undefined as string | undefined },
  activationValue: { current: undefined as string | undefined },
  mockGetUser: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: redirectMock }));
vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve({ get: () => null })),
  cookies: vi.fn(() =>
    Promise.resolve({
      get: (name: string) => {
        if (name === 'attabl_recovery' && cookieValue.current)
          return { value: cookieValue.current };
        if (name === 'attabl_activation' && activationValue.current) {
          return { value: activationValue.current };
        }
        return undefined;
      },
    }),
  ),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
    }),
  ),
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { AuthError, getAuthenticatedUser } from '../get-session';
import { enforceRecoveryDone, hasPendingRecovery } from '../recovery-guard';
import {
  signActivationMarker,
  verifyActivationMarker,
  ACTIVATION_MARKER_COOKIE,
} from '../activation-token';
import {
  clearMarkerCookie,
  clearRecoveryMarker,
  recoveryMarkerCookieOptions,
  RECOVERY_MARKER_COOKIE,
  verifyRecoveryMarker,
  signRecoveryMarker,
} from '../recovery-marker';

const ORIGINAL_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const USER = { id: 'u-1', email: 'titulaire@resto.test', factors: [] };

describe('garde de reinitialisation du mot de passe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-key';
    cookieValue.current = undefined;
    activationValue.current = undefined;
    mockGetUser.mockResolvedValue({ data: { user: USER }, error: null });
  });
  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = ORIGINAL_KEY;
  });

  it('marqueur valide du compte connecte: la page renvoie vers /reset-password', async () => {
    cookieValue.current = signRecoveryMarker('u-1');
    await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(
      /REDIRECT:.*\/reset-password$/,
    );
  });

  it('marqueur valide du compte connecte: une action ou une API est refusee en 403', async () => {
    cookieValue.current = signRecoveryMarker('u-1');
    const err = await getAuthenticatedUser().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect((err as AuthError).status).toBe(403);
    expect((err as AuthError).code).toBe('password_reset_required');
  });

  it('temoin: sans marqueur, la page et l action passent', async () => {
    await expect(enforceRecoveryDone({ id: 'u-1' })).resolves.toBeUndefined();
    expect(redirectMock).not.toHaveBeenCalled();
    await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
  });

  it('marqueur d un AUTRE compte: ignore, acces normal', async () => {
    cookieValue.current = signRecoveryMarker('u-autre');
    expect(await hasPendingRecovery('u-1')).toBe(false);
    await expect(enforceRecoveryDone({ id: 'u-1' })).resolves.toBeUndefined();
    await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
  });

  it('marqueur a 16 min (ancien TTL): toujours redirige, il vit autant que la session', async () => {
    cookieValue.current = signRecoveryMarker('u-1', Date.now() - 16 * 60 * 1000);
    await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(/REDIRECT:/);
    await expect(getAuthenticatedUser()).rejects.toBeInstanceOf(AuthError);
  });

  it('marqueur a 6 jours: toujours redirige, et /api/reset-password l accepte encore', async () => {
    const age = Date.now() - 6 * 24 * 60 * 60 * 1000;
    cookieValue.current = signRecoveryMarker('u-1', age);
    await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(/REDIRECT:/);
    expect(verifyRecoveryMarker(cookieValue.current)).toBe('u-1');
  });

  it('marqueur expire (8 jours) sur session vivante: redirige quand meme, mais ne vaut plus pour changer le mot de passe', async () => {
    cookieValue.current = signRecoveryMarker('u-1', Date.now() - 8 * 24 * 60 * 60 * 1000);
    await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(/REDIRECT:/);
    expect(verifyRecoveryMarker(cookieValue.current)).toBeNull();
  });

  it('marqueur falsifie: ignore', async () => {
    cookieValue.current = `${signRecoveryMarker('u-1')}x`;
    expect(await hasPendingRecovery('u-1')).toBe(false);
  });

  it('apres un changement reussi (marqueur efface): acces normal', async () => {
    cookieValue.current = signRecoveryMarker('u-1');
    await expect(getAuthenticatedUser()).rejects.toBeInstanceOf(AuthError);
    // /api/reset-password efface le cookie: le navigateur ne le renvoie plus.
    const del = vi.fn();
    clearRecoveryMarker({ delete: del });
    expect(del).toHaveBeenCalledWith(RECOVERY_MARKER_COOKIE);
    cookieValue.current = undefined;
    await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
  });

  it('en production, l effacement vise aussi le domaine racine du cookie', () => {
    const env = process.env as Record<string, string | undefined>;
    const oldEnv = env.NODE_ENV;
    const oldDomain = env.NEXT_PUBLIC_APP_DOMAIN;
    env.NODE_ENV = 'production';
    env.NEXT_PUBLIC_APP_DOMAIN = 'attabl.com';
    try {
      const del = vi.fn();
      clearRecoveryMarker({ delete: del });
      expect(del).toHaveBeenCalledWith({
        name: RECOVERY_MARKER_COOKIE,
        path: '/',
        domain: '.attabl.com',
      });
    } finally {
      env.NODE_ENV = oldEnv;
      env.NEXT_PUBLIC_APP_DOMAIN = oldDomain;
    }
  });

  it('en production, le cookie est pose sur le domaine racine (visible des sous-domaines)', () => {
    const env = process.env as Record<string, string | undefined>;
    const oldEnv = env.NODE_ENV;
    const oldDomain = env.NEXT_PUBLIC_APP_DOMAIN;
    env.NODE_ENV = 'production';
    env.NEXT_PUBLIC_APP_DOMAIN = 'attabl.com';
    try {
      expect(recoveryMarkerCookieOptions()).toMatchObject({
        domain: '.attabl.com',
        httpOnly: true,
        secure: true,
      });
      expect(recoveryMarkerCookieOptions()).not.toHaveProperty('maxAge');
    } finally {
      env.NODE_ENV = oldEnv;
      env.NEXT_PUBLIC_APP_DOMAIN = oldDomain;
    }
  });

  describe('marqueur d activation (client cree par la console)', () => {
    it('marqueur d activation valide: page redirigee vers la definition du mot de passe, action refusee 403', async () => {
      activationValue.current = signActivationMarker('u-1');
      await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(
        /REDIRECT:.*\/reset-password\?activation=1$/,
      );
      const err = await getAuthenticatedUser().catch((e: unknown) => e);
      expect((err as AuthError).status).toBe(403);
      expect((err as AuthError).code).toBe('password_reset_required');
    });

    it('a 6 jours: toujours redirige et accepte par la route ; a 8 jours: redirige mais refuse par la route', async () => {
      const day = 24 * 60 * 60 * 1000;
      activationValue.current = signActivationMarker('u-1', Date.now() - 6 * day);
      await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(/REDIRECT:/);
      expect(verifyActivationMarker(activationValue.current)).toBe('u-1');
      activationValue.current = signActivationMarker('u-1', Date.now() - 8 * day);
      await expect(enforceRecoveryDone({ id: 'u-1' })).rejects.toThrow(/REDIRECT:/);
      expect(verifyActivationMarker(activationValue.current)).toBeNull();
    });

    it('marqueur d un autre compte: ignore, acces normal', async () => {
      activationValue.current = signActivationMarker('autre');
      await expect(enforceRecoveryDone({ id: 'u-1' })).resolves.toBeUndefined();
      await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
    });

    it('mot de passe defini ou deconnexion (cookie efface): acces normal', async () => {
      activationValue.current = signActivationMarker('u-1');
      await expect(getAuthenticatedUser()).rejects.toBeInstanceOf(AuthError);
      const del = vi.fn();
      clearMarkerCookie({ delete: del }, ACTIVATION_MARKER_COOKIE);
      expect(del).toHaveBeenCalledWith(ACTIVATION_MARKER_COOKIE);
      activationValue.current = undefined;
      await expect(getAuthenticatedUser()).resolves.toMatchObject({ user: { id: 'u-1' } });
    });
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
      expect(readFileSync(f, 'utf8'), f).toContain('await enforceRecoveryDone(user)');
    }
  });
});

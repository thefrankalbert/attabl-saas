import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));

const { redirectToMfa, redirectToUnauthorized } = vi.hoisted(() => ({
  redirectToMfa: vi.fn((next: string): never => {
    throw new Error(`REDIRECT:${next}`);
  }),
  redirectToUnauthorized: vi.fn((): never => {
    throw new Error('UNAUTHORIZED');
  }),
}));
vi.mock('@/lib/auth/redirect-to-main', () => ({ redirectToMfa, redirectToUnauthorized }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { enforceMfa, enforcePlateforme } from '../mfa-guard';
import { claimsAal2, rpcConformes } from './plateforme-fixtures';

type Client = Parameters<typeof enforceMfa>[0];

function client(aal: 'aal1' | 'aal2' | null) {
  const getClaims = vi.fn(async () =>
    aal ? { data: { claims: { aal } }, error: null } : { data: null, error: { message: 'x' } },
  );
  return { client: { auth: { getClaims } } as unknown as Client, getClaims };
}

const WITH_FACTOR = { factors: [{ status: 'verified' }] } as never;
const NO_FACTOR = { factors: [] };

describe('enforceMfa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('super admin sans facteur: envoye vers l activation (/auth/mfa)', async () => {
    const { client: c } = client('aal1');
    await expect(
      enforceMfa(c, NO_FACTOR, { next: '/admin/platform', requireEnrollment: true }),
    ).rejects.toThrow('REDIRECT:/admin/platform');
  });

  it('facteur + session aal1: envoye vers le code, destination gardee', async () => {
    const { client: c } = client('aal1');
    await expect(
      enforceMfa(c, WITH_FACTOR, { next: '/sites/resto/admin', requireEnrollment: false }),
    ).rejects.toThrow('REDIRECT:/sites/resto/admin');
  });

  it('facteur + jeton illisible: refuse (ferme par defaut)', async () => {
    const { client: c } = client(null);
    await expect(
      enforceMfa(c, WITH_FACTOR, { next: '/admin/tenants', requireEnrollment: false }),
    ).rejects.toThrow('REDIRECT:/admin/tenants');
  });

  it('facteur + aal2: passe', async () => {
    const { client: c } = client('aal2');
    await expect(
      enforceMfa(c, WITH_FACTOR, { next: '/admin/platform', requireEnrollment: true }),
    ).resolves.toBeUndefined();
    expect(redirectToMfa).not.toHaveBeenCalled();
  });

  it('restaurateur sans facteur: passe, sans appel de plus au serveur Auth', async () => {
    const { client: c, getClaims } = client('aal1');
    await expect(
      enforceMfa(c, NO_FACTOR, { next: '/sites/resto/admin', requireEnrollment: false }),
    ).resolves.toBeUndefined();
    expect(getClaims).not.toHaveBeenCalled();
  });
});

describe('enforcePlateforme', () => {
  beforeEach(() => vi.clearAllMocks());

  function session(claims: unknown, conformes: boolean | 'erreur' = true) {
    return {
      auth: {
        getClaims: async () =>
          claims ? { data: { claims }, error: null } : { data: null, error: { message: 'x' } },
      },
      rpc: rpcConformes(conformes),
    } as unknown as Parameters<typeof enforcePlateforme>[0];
  }
  const USER = { id: 'u1' };

  it('temoin positif: session conforme, aucune redirection', async () => {
    await expect(
      enforcePlateforme(session(claimsAal2()), USER, { next: '/admin/platform' }),
    ).resolves.toBeUndefined();
    expect(redirectToMfa).not.toHaveBeenCalled();
  });

  it('preuve de plus de 12 h: renvoye sur /auth/mfa avec sa destination', async () => {
    await expect(
      enforcePlateforme(session(claimsAal2(12 * 3600 + 60)), USER, { next: '/admin/platform' }),
    ).rejects.toThrow('REDIRECT:/admin/platform');
  });

  it('la fenetre se regle (15 min): 20 min de preuve sont refusees', async () => {
    await expect(
      enforcePlateforme(session(claimsAal2(20 * 60)), USER, {
        next: '/admin/platform',
        recentWithinSeconds: 15 * 60,
      }),
    ).rejects.toThrow('REDIRECT:/admin/platform');
  });

  it('facteur non approuve: /unauthorized, jamais /auth/mfa (pas de boucle)', async () => {
    await expect(
      enforcePlateforme(session(claimsAal2(), false), USER, { next: '/admin/platform' }),
    ).rejects.toThrow('UNAUTHORIZED');
    expect(redirectToMfa).not.toHaveBeenCalled();
  });

  it('niveau illisible: /unauthorized (echec ferme)', async () => {
    await expect(
      enforcePlateforme(session(null), USER, { next: '/admin/platform' }),
    ).rejects.toThrow('UNAUTHORIZED');
  });
});

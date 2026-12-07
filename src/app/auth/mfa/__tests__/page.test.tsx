import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Page /auth/mfa: un compte plateforme ('oui') sans facteur DOIT s'enroler; un
 * compte ordinaire ('non') continue; si la lecture du statut echoue ('erreur'),
 * message d'erreur reessayable, sans activation et sans passage (echec ferme).
 */
const h = vi.hoisted(() => ({
  user: { id: 'u-1', factors: [] } as null | { id: string; factors: unknown[] },
  statut: 'non' as 'oui' | 'non' | 'erreur',
}));

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock('@/components/auth/AuthShell', () => ({
  AuthShell: ({ children }: { children: unknown }) => children,
}));
vi.mock('@/components/auth/MfaStep', () => ({ MfaStep: () => null }));
vi.mock('@/components/auth/MfaStatusError', () => ({ MfaStatusError: () => null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
  }),
}));
vi.mock('@/lib/auth/require-super-admin', () => ({
  superAdminStatus: vi.fn(async () => h.statut),
}));

import MfaPage from '../page';
import { MfaStatusError } from '@/components/auth/MfaStatusError';

async function rendre(): Promise<string> {
  try {
    const el = (await MfaPage({ searchParams: Promise.resolve({}) })) as {
      props: { children: { type: unknown; props: { mode?: string } } };
    };
    const enfant = el.props.children;
    return enfant.props.mode ?? (enfant.type === MfaStatusError ? 'erreur' : 'inconnu');
  } catch (e) {
    return (e as Error).message;
  }
}

describe('/auth/mfa: enrolement force du compte plateforme', () => {
  beforeEach(() => {
    h.user = { id: 'u-1', factors: [] };
    h.statut = 'non';
  });

  it('compte plateforme sans facteur: enrolement', async () => {
    h.statut = 'oui';
    expect(await rendre()).toBe('enroll');
  });

  it('lecture du statut en echec: message d erreur, ni activation ni redirection vers next', async () => {
    h.statut = 'erreur';
    expect(await rendre()).toBe('erreur');
  });

  it('compte ordinaire sans facteur (temoin): on continue', async () => {
    expect(await rendre()).toMatch(/^REDIRECT:/);
  });
});

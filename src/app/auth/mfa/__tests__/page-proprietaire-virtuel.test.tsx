import { describe, it, expect, vi, beforeEach } from 'vitest';
import { claimsAal2, rpcConformes } from '@/lib/auth/__tests__/plateforme-fixtures';

/**
 * Audit L2-M1: le layout admin envoie le proprietaire virtuel sur /auth/mfa des
 * que son dernier code a plus de 15 min. La page doit reprendre CETTE fenetre
 * pour un restaurant, sinon elle le renverrait au layout (code de 16 min encore
 * valable pour 12 h), qui le renverrait ici: boucle sans saisie possible.
 */
const h = vi.hoisted(() => ({ ageSeconds: 16 * 60 }));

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
    auth: {
      getUser: async () => ({
        data: { user: { id: 'super-1', factors: [{ status: 'verified' }] } },
      }),
      getClaims: async () => ({ data: { claims: claimsAal2(h.ageSeconds) }, error: null }),
    },
    rpc: rpcConformes(true),
  }),
}));
vi.mock('@/lib/auth/mfa-assurance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/mfa-assurance')>()),
  currentAssuranceLevel: async () => 'aal2',
}));
vi.mock('@/lib/auth/require-super-admin', () => ({
  isSuperAdmin: async () => true,
  superAdminStatus: async () => 'oui',
}));
// Non membre de la destination: la preuve de plateforme est exigee.
vi.mock('@/lib/auth/next-exige-plateforme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/next-exige-plateforme')>()),
  nextExigePreuvePlateforme: async () => true,
}));

import MfaPage from '../page';

async function rendre(next: string): Promise<string> {
  try {
    const el = (await MfaPage({ searchParams: Promise.resolve({ next }) })) as {
      props: { children: { props: { mode?: string } } };
    };
    return el.props.children.props.mode ?? 'inconnu';
  } catch (e) {
    return (e as Error).message;
  }
}

describe('/auth/mfa: fenetre du proprietaire virtuel', () => {
  beforeEach(() => {
    h.ageSeconds = 16 * 60;
  });

  it('restaurant non membre, code de 16 min: le formulaire de code s ouvre', async () => {
    expect(await rendre('/sites/resto/admin')).toBe('challenge');
  });

  it('temoin: restaurant non membre, code de 14 min: on continue vers le restaurant', async () => {
    h.ageSeconds = 14 * 60;
    expect(await rendre('/sites/resto/admin')).toBe('REDIRECT:/sites/resto/admin');
  });

  it('temoin: console, code de 16 min: la fenetre reste 12 h, on continue', async () => {
    expect(await rendre('/admin/platform')).toBe('REDIRECT:/admin/platform');
  });
});

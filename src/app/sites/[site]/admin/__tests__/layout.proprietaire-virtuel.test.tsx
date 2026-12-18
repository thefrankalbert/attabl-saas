import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';

// Audit L2-M1 (2026-12-13): un super administrateur entre dans un restaurant
// dont il n'est pas membre (proprietaire virtuel). Le layout exige un code de
// moins de 15 min (12 h avant) et inscrit l'entree au journal de la plateforme,
// quel que soit le chemin (URL directe comprise). Un vrai membre n'est touche
// par rien de cela. Regles testees ailleurs (session-plateforme, trace) : ici,
// le BRANCHEMENT du layout.

const state = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>,
  billing: vi.fn(),
  enforceMfa: vi.fn(async () => undefined),
  enforcePlateforme: vi.fn(async () => undefined),
  trace: vi.fn(async () => true),
  /** Ligne de membre direct du restaurant (null = non membre). */
  membre: null as Record<string, unknown> | null,
}));

// Composants du shell: remplaces par des doublures nommees. Le layout est
// appele comme une fonction, son arbre est inspecte sans rendu.
const stub = (name: string) => {
  const C = ({ children }: { children?: ReactNode }) => children ?? null;
  Object.defineProperty(C, 'name', { value: name });
  return C;
};

vi.mock('@/components/admin/SubscriptionBanners', () => ({
  SubscriptionBanners: stub('SubscriptionBanners'),
}));
vi.mock('@/components/admin/AdminLayoutClient', () => ({
  AdminLayoutClient: stub('AdminLayoutClient'),
}));
vi.mock('@/contexts/SubscriptionContext', () => ({
  SubscriptionProvider: stub('SubscriptionProvider'),
}));
vi.mock('@/contexts/PermissionsContext', () => ({
  PermissionsProvider: stub('PermissionsProvider'),
}));
vi.mock('@/components/admin/AdminIdleWrapper', () => ({
  AdminIdleWrapper: stub('AdminIdleWrapper'),
}));
vi.mock('@/components/providers/QueryProvider', () => ({
  QueryProvider: stub('QueryProvider'),
}));
vi.mock('@/components/admin/OfflineIndicator', () => ({
  OfflineIndicator: stub('OfflineIndicator'),
}));
vi.mock('@/components/shared/OutboxIdentity', () => ({
  OutboxIdentity: stub('OutboxIdentity'),
}));
vi.mock('@/components/features/command-palette/CommandPalette', () => ({
  CommandPalette: stub('CommandPalette'),
}));
vi.mock('@/contexts/ShortcutsContext', () => ({
  ShortcutsProvider: stub('ShortcutsProvider'),
}));
vi.mock('@/components/admin/AdminBreadcrumbs', () => ({
  AdminBreadcrumbs: stub('AdminBreadcrumbs'),
}));
vi.mock('@/components/admin/NotificationCenter', () => ({
  NotificationCenter: stub('NotificationCenter'),
}));
vi.mock('@/components/admin/AdminContentWrapper', () => ({
  AdminContentWrapper: stub('AdminContentWrapper'),
}));
vi.mock('@/components/admin/OnboardingResumeDialog', () => ({
  OnboardingResumeDialog: stub('OnboardingResumeDialog'),
}));
vi.mock('@/contexts/SoundContext', () => ({ SoundProvider: stub('SoundProvider') }));
vi.mock('@/components/admin/LockedSubscriptionRedirect', () => ({
  LockedSubscriptionRedirect: stub('LockedSubscriptionRedirect'),
}));
vi.mock('@/lib/app-version', () => ({ APP_VERSION: 'test' }));
// Double authentification: la regle est testee dans lib/auth (mfa-guard); ici
// seul le branchement du layout compte.
vi.mock('@/lib/auth/mfa-guard', () => ({
  enforceMfa: state.enforceMfa,
  enforcePlateforme: state.enforcePlateforme,
  enforcePasswordStepDone: vi.fn(),
}));
vi.mock('@/lib/auth/trace-proprietaire-virtuel', () => ({
  tracerAccesProprietaireVirtuel: state.trace,
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('@/lib/cache', () => ({ getTenant: async () => state.tenant }));
vi.mock('@/lib/auth/redirect-to-main', () => ({
  redirectToLogin: () => {
    throw new Error('redirectToLogin');
  },
  redirectToUnauthorized: () => {
    throw new Error('redirectToUnauthorized');
  },
}));

// Session: 1re lecture admin_users = ligne de membre direct (ou rien), 2e =
// ligne de plateforme vivante du super administrateur.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    let lectures = 0;
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'order', 'limit', 'in']) chain[m] = () => chain;
    chain.maybeSingle = async () => {
      lectures += 1;
      if (lectures === 1) return { data: state.membre, error: null };
      return {
        data: { id: 'super-row', user_id: 'u1', tenant_id: 't-plateforme', full_name: 'Ops' },
        error: null,
      };
    };
    chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
    return {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u1', email: 'ops@b.c' } }, error: null }),
      },
      from: () => chain,
    };
  },
}));
// Suivi d'activite en arriere-plan: son echec est avale par le layout.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    throw new Error('hors perimetre du test');
  },
}));
vi.mock('@/lib/billing/tenant-billing-ids', () => ({
  getTenantBillingIds: (id: string) => state.billing(id),
}));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

async function ouvrir(): Promise<void> {
  state.tenant = {
    id: 't1',
    slug: 'resto',
    name: 'Chez Awa',
    is_active: true,
    suspended_at: null,
    onboarding_completed: true,
    subscription_status: 'active',
    trial_ends_at: null,
  };
  const { default: AdminLayout } = await import('../layout');
  await AdminLayout({ children: null, params: Promise.resolve({ site: 'resto' }) });
}

describe('AdminLayout - proprietaire virtuel (L2-M1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.billing.mockResolvedValue({ stripe_subscription_id: null });
    state.trace.mockResolvedValue(true);
    state.membre = null;
  });

  it('non membre: code de moins de 15 min exige, entree tracee (voie page)', async () => {
    await ouvrir();
    expect(state.enforcePlateforme).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 'u1' }),
      { next: '/sites/resto/admin', recentWithinSeconds: 15 * 60 },
    );
    expect(state.trace).toHaveBeenCalledWith({ userId: 'u1', email: 'ops@b.c' }, 't1', 'page');
  });

  it('code trop ancien: la garde redirige AVANT toute trace, rien n est rendu', async () => {
    state.enforcePlateforme.mockRejectedValueOnce(new Error('REDIRECT:/auth/mfa'));
    await expect(ouvrir()).rejects.toThrow('REDIRECT:/auth/mfa');
    expect(state.trace).not.toHaveBeenCalled();
  });

  it('journal en panne: simple lecture, la page s affiche quand meme', async () => {
    state.trace.mockResolvedValue(false);
    await expect(ouvrir()).resolves.toBeUndefined();
  });

  it('temoin negatif: un vrai membre n est ni soumis aux 15 min ni trace', async () => {
    state.membre = {
      id: 'a1',
      user_id: 'u1',
      tenant_id: 't1',
      postes: ['owner'],
      permission_overrides: null,
      full_name: 'Awa',
    };
    await ouvrir();
    expect(state.enforcePlateforme).not.toHaveBeenCalled();
    expect(state.trace).not.toHaveBeenCalled();
  });
});

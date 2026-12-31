import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement, ReactNode } from 'react';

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
vi.mock('@/components/admin/OnboardingGate', () => ({ OnboardingGate: stub('OnboardingGate') }));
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

/** Ouvre l'espace; rend le restaurant que la garde d'installation demande de finir. */
async function ouvrir(tenant: Record<string, unknown> = {}): Promise<string | null> {
  state.tenant = {
    id: 't1',
    slug: 'resto',
    name: 'Chez Awa',
    is_active: true,
    suspended_at: null,
    onboarding_completed: true,
    subscription_status: 'active',
    trial_ends_at: null,
    ...tenant,
  };
  const { default: AdminLayout } = await import('../layout');
  const arbre = await AdminLayout({ children: null, params: Promise.resolve({ site: 'resto' }) });
  const garde = (arbre as ReactElement<{ children: ReactElement<{ tenantSlug: string | null }> }>)
    .props.children;
  expect((garde.type as { name?: string }).name).toBe('OnboardingGate');
  return garde.props.tenantSlug;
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
    await expect(ouvrir()).resolves.toBeNull();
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

// Inscription inachevee (2026-12-31): entre dans l'espace, le proprietaire
// prenait une commande en XAF (defaut de la base); la devise etait alors figee
// et le lancement en XOF refuse. Il finit donc son installation d'abord.
describe('AdminLayout - inscription inachevee', () => {
  const membre = (postes: string[], over: Record<string, unknown> = {}) => ({
    id: 'a1',
    user_id: 'u1',
    tenant_id: 't1',
    postes,
    permission_overrides: null,
    full_name: 'Awa',
    ...over,
  });
  const INACHEVE = { onboarding_completed: false };

  beforeEach(() => {
    vi.clearAllMocks();
    state.billing.mockResolvedValue({ stripe_subscription_id: null });
    state.trace.mockResolvedValue(true);
    state.membre = membre(['owner']);
  });

  it('proprietaire: envoye finir l installation de CE restaurant', async () => {
    await expect(ouvrir(INACHEVE)).resolves.toBe('resto');
  });

  it('proprietaire qui cumule un autre poste: envoye aussi', async () => {
    state.membre = membre(['waiter', 'owner']);
    await expect(ouvrir(INACHEVE)).resolves.toBe('resto');
  });

  it('installation finie: il entre', async () => {
    await expect(ouvrir()).resolves.toBeNull();
  });

  it.each([['active'], ['past_due']])('abonnement %s: envoye aussi', async (statut) => {
    await expect(ouvrir({ ...INACHEVE, subscription_status: statut })).resolves.toBe('resto');
  });

  it.each([['manager'], ['chef'], ['cashier'], ['waiter']])(
    'membre de l equipe (%s): il entre',
    async (poste) => {
      state.membre = membre([poste]);
      await expect(ouvrir(INACHEVE)).resolves.toBeNull();
    },
  );

  it('super administrateur en prise en main: il entre', async () => {
    state.membre = null;
    await expect(ouvrir(INACHEVE)).resolves.toBeNull();
  });

  it('super administrateur membre du restaurant: il entre', async () => {
    state.membre = membre(['owner'], { is_super_admin: true });
    await expect(ouvrir(INACHEVE)).resolves.toBeNull();
  });

  it.each([
    ['essai expire', { subscription_status: 'trial', trial_ends_at: '2026-01-01T00:00:00Z' }],
    ['gele', { subscription_status: 'frozen', is_active: false }],
    ['suspendu', { suspended_at: '2026-01-01T00:00:00Z' }],
  ])('restaurant coupe (%s): la page d abonnement reste atteignable', async (_cas, coupe) => {
    await expect(ouvrir({ ...INACHEVE, ...coupe })).resolves.toBeNull();
  });
});

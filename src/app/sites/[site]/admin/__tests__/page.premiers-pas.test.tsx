import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { isValidElement, type ReactElement, type ReactNode } from 'react';
import { getEffectiveLevels } from '@/lib/permissions';

// Bloc "premiers pas" du tableau de bord (lot 4 B) : l'etape "equipe" disparait
// pour qui gere seul (taille 1-2), le bloc disparait quand la lecture du profil
// echoue, et l'aide ne cite que des postes que la personne peut donner.

const state = vi.hoisted(() => ({
  tenantRow: { data: null as unknown, error: null as unknown },
  postes: { data: [] as unknown[], error: null as unknown },
  warn: vi.fn(),
  erreurLecture: null as null | 'admin_users' | 'orders',
  postesActeur: ['owner'] as string[],
}));

const requireAdminMember = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/require-admin-permission', () => ({ requireAdminMember }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/cache', () => ({
  getTenant: async () => ({
    id: 't1',
    slug: 'resto',
    name: 'Chez Awa',
    establishment_type: 'restaurant',
    activation_events: {},
  }),
}));
vi.mock('@/lib/auth/page-tenant-slug', () => ({ resolvePageTenantSlug: async () => 'resto' }));
vi.mock('@/lib/service-day', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/service-day')>()),
  fetchRestaurantDayStart: async () => null,
}));
vi.mock('@/lib/dashboard/channel-buckets', () => ({
  buildChannelBuckets: () => [],
  fetchChartPayments: async () => ({ data: [] }),
}));
vi.mock('@/lib/logger', () => ({
  logger: { warn: state.warn, error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/admin/DashboardClient', () => ({ default: () => null }));
vi.mock('@/components/admin/ReprintQrBanner', () => ({ default: () => null }));
vi.mock('@/components/admin/TenantNotFound', () => ({ default: () => null }));
vi.mock('@/components/admin/AdminSrTitle', () => ({ default: () => null }));

// Chaque requete rend un resultat vide, sauf la lecture du profil du restaurant
// (colonnes taille_equipe) et celle des reglages par poste.
function builder(table: string, cols = '') {
  const b: Record<string, unknown> = {};
  for (const m of ['eq', 'gte', 'lt', 'is', 'not', 'in', 'order', 'limit', 'range', 'single']) {
    b[m] = () => b;
  }
  b.select = (c: string) => builder(table, c);
  b.maybeSingle = () => b;
  b.then = (resolve: (v: unknown) => unknown) =>
    resolve(
      state.erreurLecture === table && cols === 'id'
        ? { data: null, error: { message: 'lecture refusee' } }
        : table === 'tenants' && cols.includes('taille_equipe')
          ? state.tenantRow
          : table === 'poste_permissions'
            ? state.postes
            : { data: [], count: 0, error: null },
    );
  return b;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => builder(table),
    rpc: async () => ({ data: null }),
  }),
}));

function trouve(node: ReactNode, type: unknown): ReactElement | undefined {
  for (const c of React.Children.toArray(node)) {
    if (!isValidElement(c)) continue;
    if (c.type === type) return c;
    const dedans = trouve((c.props as { children?: ReactNode }).children, type);
    if (dedans) return dedans;
  }
  return undefined;
}

async function props() {
  requireAdminMember.mockResolvedValue({
    levels: getEffectiveLevels({ postes: state.postesActeur as never }),
  });
  const { default: Page } = await import('../page');
  const el = (await Page({ params: Promise.resolve({ site: 'resto' }) })) as ReactElement;
  const { default: DashboardClient } = await import('@/components/admin/DashboardClient');
  const client = trouve(el, DashboardClient) ?? (el.type === DashboardClient ? el : undefined);
  return (client?.props ?? {}) as {
    firstSteps?: { qr: boolean | null; team: boolean | null };
    firstStepsTeamPostes: string[];
  };
}

beforeEach(() => {
  state.warn.mockClear();
  state.erreurLecture = null;
  state.postes = { data: [], error: null };
  state.postesActeur = ['owner'];
  state.tenantRow = {
    data: { establishment_type: 'restaurant', taille_equipe: '3-7', establishment_details: {} },
    error: null,
  };
});

describe('Tableau de bord - premiers pas (lot 4 B)', () => {
  it('taille 1-2 : l etape equipe est absente (null) et aucun poste n est propose', async () => {
    state.tenantRow = {
      data: { establishment_type: 'restaurant', taille_equipe: '1-2', establishment_details: {} },
      error: null,
    };
    const p = await props();
    expect(p.firstSteps?.team).toBeNull();
    expect(p.firstStepsTeamPostes).toEqual([]);
  });

  it('temoin : taille 3-7, l etape equipe est un booleen et les postes sont proposes', async () => {
    const p = await props();
    expect(typeof p.firstSteps?.team).toBe('boolean');
    expect(p.firstStepsTeamPostes).toEqual(['waiter', 'cook', 'cashier']);
  });

  it('cuisine sans salle : pas d etape QR de table (null)', async () => {
    state.tenantRow = {
      data: { establishment_type: 'dark_kitchen', taille_equipe: '3-7', establishment_details: {} },
      error: null,
    };
    expect((await props()).firstSteps?.qr).toBeNull();
  });

  it('temoin negatif : restaurant, l etape QR reste un booleen', async () => {
    expect(typeof (await props()).firstSteps?.qr).toBe('boolean');
  });

  it('lecture du profil en erreur : le bloc disparait et l erreur est journalisee', async () => {
    state.tenantRow = { data: null, error: { message: 'column does not exist' } };
    const p = await props();
    expect(p.firstSteps).toBeUndefined();
    expect(state.warn).toHaveBeenCalledWith(
      'Admin dashboard: profil du restaurant illisible',
      expect.objectContaining({ tenantId: 't1' }),
    );
  });

  it('temoin negatif : sans erreur, rien n est journalise pour le profil', async () => {
    await props();
    expect(state.warn).not.toHaveBeenCalledWith(
      'Admin dashboard: profil du restaurant illisible',
      expect.anything(),
    );
  });

  it('le type lu avec le profil (pas le cache) decide des postes proposes', async () => {
    state.tenantRow = {
      data: { establishment_type: 'fastfood', taille_equipe: '3-7', establishment_details: {} },
      error: null,
    };
    expect((await props()).firstStepsTeamPostes).toEqual(['crew']);
  });

  it('l aide ne cite que des postes que la personne peut donner', async () => {
    state.postesActeur = ['manager'];
    state.tenantRow = {
      data: { establishment_type: 'restaurant', taille_equipe: '8+', establishment_details: {} },
      error: null,
    };
    // temoin : sans reglage particulier, le gerant peut donner tous les postes
    expect((await props()).firstStepsTeamPostes).toContain('cook');
    // un reglage donne au cuisinier un droit que le gerant n'a qu'en partie
    state.postes = {
      data: [{ poste: 'cook', permissions: { 'billing.manage': true } }],
      error: null,
    };
    const p = await props();
    expect(p.firstStepsTeamPostes).not.toContain('cook');
    expect(p.firstStepsTeamPostes).toContain('waiter');
  });

  it('lecture des membres en erreur : le bloc disparait et l erreur est journalisee', async () => {
    state.erreurLecture = 'admin_users';
    const p = await props();
    expect(p.firstSteps).toBeUndefined();
    expect(state.warn).toHaveBeenCalledWith(
      'Admin dashboard: lecture des membres impossible',
      expect.objectContaining({ tenantId: 't1', error: 'lecture refusee' }),
    );
  });

  it('lecture des commandes payees en erreur : le bloc disparait et l erreur est journalisee', async () => {
    state.erreurLecture = 'orders';
    const p = await props();
    expect(p.firstSteps).toBeUndefined();
    expect(state.warn).toHaveBeenCalledWith(
      'Admin dashboard: lecture des commandes payees impossible',
      expect.objectContaining({ tenantId: 't1', error: 'lecture refusee' }),
    );
  });

  it('temoin negatif : sans erreur, ni membres ni commandes ne sont journalises', async () => {
    await props();
    expect(state.warn).not.toHaveBeenCalledWith(
      'Admin dashboard: lecture des membres impossible',
      expect.anything(),
    );
    expect(state.warn).not.toHaveBeenCalledWith(
      'Admin dashboard: lecture des commandes payees impossible',
      expect.anything(),
    );
  });
});

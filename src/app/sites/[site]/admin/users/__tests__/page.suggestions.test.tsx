import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { isValidElement, type ReactElement, type ReactNode } from 'react';

// Ecran Equipe (lot 4 B) : postes de depart proposes selon le type et la taille ;
// quand la lecture du profil du restaurant echoue, la page s'ouvre quand meme,
// sans suggestion, et l'erreur est journalisee.

const state = vi.hoisted(() => ({
  profil: { data: null as unknown, error: null as unknown },
  warn: vi.fn(),
}));

vi.mock('@/lib/auth/require-admin-permission', () => ({ requireAdminPermission: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/cache', () => ({
  getTenant: async () => ({ id: 't1', slug: 'resto', establishment_type: 'restaurant' }),
}));
vi.mock('@/lib/auth/page-tenant-slug', () => ({ resolvePageTenantSlug: async () => 'resto' }));
vi.mock('@/lib/logger', () => ({
  logger: { warn: state.warn, error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/admin/UsersClient', () => ({ default: () => null }));
vi.mock('@/components/admin/TenantNotFound', () => ({ default: () => null }));

function builder(table: string, cols = '') {
  const b: Record<string, unknown> = {};
  for (const m of ['eq', 'is', 'not', 'neq', 'order', 'range', 'limit']) b[m] = () => b;
  b.select = (c: string) => builder(table, c);
  const resultat = () =>
    table === 'tenants' && cols.includes('taille_equipe')
      ? state.profil
      : table === 'admin_users' && !cols.includes('*')
        ? { data: { id: 'a1' }, error: null }
        : { data: [], count: 0, error: null };
  b.maybeSingle = async () => resultat();
  b.then = (resolve: (v: unknown) => unknown) => resolve(resultat());
  return b;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => builder(table),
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
  const { default: Page } = await import('../page');
  const el = (await Page({
    params: Promise.resolve({ site: 'resto' }),
    searchParams: Promise.resolve({}),
  })) as ReactElement;
  const { default: UsersClient } = await import('@/components/admin/UsersClient');
  return (trouve(el, UsersClient)?.props ?? {}) as {
    suggestedPostes: string[];
    soloTeam: boolean;
  };
}

beforeEach(() => {
  state.warn.mockClear();
  state.profil = {
    data: { establishment_type: 'bar', taille_equipe: '3-7', establishment_details: {} },
    error: null,
  };
});

describe('Page Equipe - postes de depart (lot 4 B)', () => {
  it('temoin : un bar de 3 a 7 personnes propose barman puis serveur', async () => {
    const p = await props();
    expect(p.suggestedPostes).toEqual(['bartender', 'waiter']);
    expect(p.soloTeam).toBe(false);
  });

  it('taille 1-2 : aucune suggestion et l equipe est dite solo', async () => {
    state.profil = {
      data: { establishment_type: 'bar', taille_equipe: '1-2', establishment_details: {} },
      error: null,
    };
    const p = await props();
    expect(p.suggestedPostes).toEqual([]);
    expect(p.soloTeam).toBe(true);
  });

  it('lecture du profil en erreur : page ouverte, aucune suggestion, erreur journalisee', async () => {
    state.profil = { data: null, error: { message: 'column does not exist' } };
    const p = await props();
    expect(p.suggestedPostes).toEqual([]);
    expect(p.soloTeam).toBe(false);
    expect(state.warn).toHaveBeenCalledWith(
      'Users page: profil du restaurant illisible',
      expect.objectContaining({ tenantId: 't1' }),
    );
  });
});

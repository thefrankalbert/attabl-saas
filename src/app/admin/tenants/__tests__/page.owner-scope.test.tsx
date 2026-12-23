import { describe, it, expect, vi } from 'vitest';

// Audit d'equipe du 2026-11-27 (onboarding C1): en mode proprietaire, la page
// lisait en service_role TOUS les restaurants de l'utilisateur, y compris ceux
// ou il n'est qu'employe (plan, abonnement, logo). Le filtre lit les postes.

const { adminIn, adminIs, adminOrder, memberships } = vi.hoisted(() => ({
  adminIn: vi.fn(),
  adminIs: vi.fn(),
  adminOrder: vi.fn(),
  memberships: {
    rows: [] as Array<{
      role: string;
      postes: string[];
      tenant_id: string;
      is_super_admin: boolean;
    }>,
  },
}));

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock('@/lib/auth/mfa-guard', () => ({
  enforceMfa: vi.fn(async () => {}),
  enforcePasswordStepDone: vi.fn(),
  enforcePlateforme: vi.fn(async () => {}),
}));
vi.mock('../tenants-page-client', () => ({ default: () => null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.is = async () => ({
      data: memberships.rows.map((r) => ({ ...r, full_name: 'A', tenants: null })),
    });
    // Veille lot 1 bis: les restaurants du proprietaire sont lus par le client
    // de session (RLS), plus en service_role.
    const tenants = {
      select: () => ({
        in: (col: string, ids: string[]) => {
          adminIn(col, ids);
          const res = Object.assign(Promise.resolve({ data: [] }), {
            order: (c: string) => {
              adminOrder(c);
              return Promise.resolve({ data: [] });
            },
          });
          return Object.assign(res, {
            is: (c: string, v: unknown) => {
              adminIs(c, v);
              return res;
            },
          });
        },
      }),
    };
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.c' } } }) },
      from: (table: string) => (table === 'tenants' ? tenants : b),
    };
  },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    throw new Error('service_role interdit en mode proprietaire');
  },
}));

import TenantsPage from '../page';

describe('/admin/tenants en mode proprietaire', () => {
  it('ne lit que les restaurants dont il est PROPRIETAIRE', async () => {
    memberships.rows = [
      { role: 'owner', postes: ['owner'], tenant_id: 'resto-a', is_super_admin: false },
      { role: 'waiter', postes: ['waiter'], tenant_id: 'resto-b', is_super_admin: false },
    ];
    await TenantsPage();
    expect(adminIn).toHaveBeenCalledWith('id', ['resto-a']);
  });

  it('temoin: deux restaurants possedes, les deux sont lus', async () => {
    adminIn.mockClear();
    memberships.rows = [
      { role: 'owner', postes: ['owner'], tenant_id: 'resto-a', is_super_admin: false },
      { role: 'owner', postes: ['owner'], tenant_id: 'resto-c', is_super_admin: false },
    ];
    await TenantsPage();
    expect(adminIn).toHaveBeenCalledWith('id', ['resto-a', 'resto-c']);
  });

  it('un restaurant supprime (corbeille) n est pas lu', async () => {
    // Verification super administrateur du 2026-12-19: la requete proprietaire
    // ne filtrait pas deleted_at, un restaurant mis a la corbeille restait
    // affiche et compte dans son pilotage.
    adminIs.mockClear();
    memberships.rows = [
      { role: 'owner', postes: ['owner'], tenant_id: 'resto-a', is_super_admin: false },
    ];
    await TenantsPage();
    expect(adminIs).toHaveBeenCalledWith('deleted_at', null);
  });

  it('trie les restaurants, pour un ordre stable d une visite a l autre', async () => {
    adminOrder.mockClear();
    memberships.rows = [
      { role: 'owner', postes: ['owner'], tenant_id: 'resto-a', is_super_admin: false },
    ];
    await TenantsPage();
    expect(adminOrder).toHaveBeenCalledWith('name');
  });
});

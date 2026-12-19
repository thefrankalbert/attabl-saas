import { describe, it, expect, vi } from 'vitest';

// Verification super administrateur du 2026-12-19 (KO-1): le pilotage lisait
// TOUS les tenants, y compris le compte prive `__platform` et les restaurants
// supprimes. Resultat: "1 / 3 en ligne", un faux site "Platform" et une
// alerte "Site desactive" permanente. Chaque requete doit exclure les deux.

const { calls } = vi.hoisted(() => ({
  calls: [] as Array<Array<[string, unknown[]]>>,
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
      data: [{ is_super_admin: true, postes: [], full_name: 'SA', tenant_id: 'p', tenants: null }],
    });
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.c' } } }) },
      from: () => b,
    };
  },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => {
      const chain: Array<[string, unknown[]]> = [];
      calls.push(chain);
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => ok({ data: [], count: 0 }),
      };
      for (const m of ['select', 'eq', 'neq', 'is', 'order', 'limit']) {
        q[m] = (...args: unknown[]) => {
          chain.push([m, args]);
          return q;
        };
      }
      return q;
    },
  }),
}));

import TenantsPage from '../page';

describe('/admin/tenants en mode super administrateur', () => {
  it('chaque requete exclut le compte prive __platform et les restaurants supprimes', async () => {
    calls.length = 0;
    await TenantsPage();
    expect(calls).toHaveLength(4);
    for (const chain of calls) {
      expect(chain).toContainEqual(['neq', ['slug', '__platform']]);
      expect(chain).toContainEqual(['is', ['deleted_at', null]]);
    }
  });

  it('temoin: le compte des sites en ligne garde son filtre is_active', async () => {
    calls.length = 0;
    await TenantsPage();
    const actifs = calls.filter((c) => c.some(([m, a]) => m === 'eq' && a[0] === 'is_active'));
    expect(actifs).toHaveLength(1);
  });
});

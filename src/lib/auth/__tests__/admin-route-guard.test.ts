import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isAdminMemberDenied, isAdminRouteDenied } from '../admin-route-guard';
import { claimsAal2, rpcConformes } from './plateforme-fixtures';

type Reply = { data: unknown; error: unknown };

/** Faux client: file de reponses `admin_users` (membre, puis super admin). */
function client(admin: Reply[], aal: 'aal1' | 'aal2' | null): SupabaseClient {
  const queue = [...admin];
  return {
    auth: {
      getClaims: async () =>
        aal
          ? { data: { claims: aal === 'aal2' ? claimsAal2() : { aal } }, error: null }
          : { data: null, error: { message: 'x' } },
    },
    rpc: rpcConformes(true),
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'limit', 'in']) chain[m] = () => chain;
      chain.maybeSingle = async () => queue.shift() ?? { data: null, error: null };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const sansLigne: Reply = { data: null, error: null };
const superAdmin: Reply = { data: { id: 'sa-1' }, error: null };

describe.each([
  ['isAdminRouteDenied', (c: SupabaseClient) => isAdminRouteDenied(c, 'u', 't', 'team.manage')],
  ['isAdminMemberDenied', (c: SupabaseClient) => isAdminMemberDenied(c, 'u', 't')],
])('%s - super admin sans ligne (proxy)', (_name, denied) => {
  it('aal1: laisse passer vers le layout / les gardes de page, qui invitent a saisir le code', async () => {
    expect(await denied(client([sansLigne, superAdmin], 'aal1'))).toBe(false);
  });

  it('temoin negatif: non super admin sans ligne en aal1 reste refuse', async () => {
    expect(await denied(client([sansLigne, sansLigne], 'aal1'))).toBe(true);
  });

  it('temoin negatif: super admin dont le niveau est illisible reste refuse', async () => {
    expect(await denied(client([sansLigne, superAdmin], null))).toBe(true);
  });

  it('temoin positif: super admin aal2 admis', async () => {
    expect(await denied(client([sansLigne, superAdmin], 'aal2'))).toBe(false);
  });
});

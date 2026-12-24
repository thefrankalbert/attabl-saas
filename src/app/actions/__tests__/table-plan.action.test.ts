import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, serving, entitled, AuthError } = vi.hoisted(() => ({
  auth: vi.fn(),
  serving: vi.fn(),
  entitled: vi.fn(),
  AuthError: class AuthError extends Error {
    status = 403;
  },
}));
vi.mock('@/lib/auth/get-session', () => ({ getAuthenticatedUserForTenant: auth, AuthError }));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: serving,
  TenantLockedError: class TenantLockedError extends Error {},
}));
vi.mock('@/lib/plans/assert-feature', () => ({ isFeatureEntitled: entitled }));

import { actionSavePlanPositions } from '@/app/actions/table-plan';

const T = '22222222-2222-4222-a222-222222222222';
const Z = '44444444-4444-4444-a444-444444444444';
const A = '55555555-5555-4555-a555-555555555555';
const B = '66666666-6666-4666-a666-666666666666';

/** Client Supabase qui note chaque ecriture et repond un nombre de lignes par table. */
function db(rows: Record<string, number>) {
  const writes: Array<{ values: unknown; filters: Record<string, string> }> = [];
  const supabase = {
    from: () => ({
      update: (values: unknown) => {
        const write = { values, filters: {} as Record<string, string> };
        writes.push(write);
        const chain = {
          eq: (column: string, value: string) => {
            write.filters[column] = value;
            return chain;
          },
          then: (ok: (r: { error: null; count: number }) => unknown) =>
            Promise.resolve({ error: null, count: rows[write.filters.id] ?? 0 }).then(ok),
        };
        return chain;
      },
    }),
  };
  return { supabase, writes };
}

describe('actionSavePlanPositions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    entitled.mockResolvedValue(true);
  });

  it('ecrit chaque position, bornee au restaurant et a la salle ; null = automatique', async () => {
    const { supabase, writes } = db({ [A]: 1, [B]: 1 });
    auth.mockResolvedValue({ supabase });
    const result = await actionSavePlanPositions(T, Z, [
      { tableId: A, position: { x: 220, y: 60 } },
      { tableId: B, position: null },
    ]);
    expect(result).toEqual({ success: true });
    expect(auth).toHaveBeenCalledWith(T, 'settings.edit');
    expect(writes).toEqual([
      { values: { plan_x: 220, plan_y: 60 }, filters: { id: A, tenant_id: T, zone_id: Z } },
      { values: { plan_x: null, plan_y: null }, filters: { id: B, tenant_id: T, zone_id: Z } },
    ]);
  });

  it('aucune ligne ecrite (RLS ou table d ailleurs) : echec, pas un faux succes', async () => {
    const { supabase } = db({});
    auth.mockResolvedValue({ supabase });
    const result = await actionSavePlanPositions(T, Z, [{ tableId: A, position: { x: 0, y: 0 } }]);
    expect(result).toEqual({ error: 'Table introuvable' });
  });

  it.each([
    ['hors du plan', { x: 4001, y: 0 }],
    ['negative', { x: -1, y: 0 }],
    ['non entiere', { x: 1.5, y: 0 }],
  ])('position %s : refusee avant toute lecture', async (_cas, position) => {
    expect((await actionSavePlanPositions(T, Z, [{ tableId: A, position }])).error).toBeDefined();
    expect(auth).not.toHaveBeenCalled();
  });

  it('sans le droit, ou sans offre avec plan de salle : rien n est ecrit', async () => {
    auth.mockRejectedValue(new AuthError('non'));
    expect((await actionSavePlanPositions(T, Z, [])).error).toBe('Permissions insuffisantes');

    const { supabase, writes } = db({ [A]: 1 });
    auth.mockResolvedValue({ supabase });
    entitled.mockResolvedValue(false);
    const result = await actionSavePlanPositions(T, Z, [{ tableId: A, position: { x: 0, y: 0 } }]);
    expect(result.error).toContain('Pro');
    expect(writes).toEqual([]);
  });
});

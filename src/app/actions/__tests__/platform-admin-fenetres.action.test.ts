import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError } from '@/lib/auth/get-session';

// Fenetres de preuve du perimetre plateforme (PR B2): 15 min pour les six gestes
// sensibles, 12 h (valeur par defaut de requireSuperAdmin) pour les autres.
// Un refus de reverification remonte avec son code, que les interfaces lisent.

const { requireSuperAdmin, service } = vi.hoisted(() => {
  const service = {
    suspendTenant: vi.fn(),
    setCustomDomain: vi.fn(),
    softDeleteTenant: vi.fn(),
    banAdminUser: vi.fn(),
    softDeleteAdminUser: vi.fn(),
    recordImpersonation: vi.fn(),
    unsuspendTenant: vi.fn(),
    restoreTenant: vi.fn(),
    unbanAdminUser: vi.fn(),
    restoreAdminUser: vi.fn(),
  };
  return { requireSuperAdmin: vi.fn(), service };
});
vi.mock('@/lib/auth/require-super-admin', () => ({ requireSuperAdmin }));
vi.mock('@/services/platform-admin.service', () => ({ createPlatformAdminService: () => service }));
vi.mock('@/services/platform-settings.service', () => ({ saveSupportContact: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { slug: 'resto' }, error: null }) }),
      }),
    }),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import * as actions from '../platform-admin';

const ID = '3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f';
const QUINZE_MIN = { recentWithinSeconds: 15 * 60 };

const sensibles: Array<[string, () => Promise<unknown>]> = [
  ['actionSuspendTenant', () => actions.actionSuspendTenant(ID)],
  ['actionSoftDeleteTenant', () => actions.actionSoftDeleteTenant(ID)],
  ['actionSetTenantCustomDomain', () => actions.actionSetTenantCustomDomain(ID, '')],
  ['actionBanAdminUser', () => actions.actionBanAdminUser(ID)],
  ['actionSoftDeleteAdminUser', () => actions.actionSoftDeleteAdminUser(ID)],
  ['actionImpersonateTenant', () => actions.actionImpersonateTenant(ID)],
];

const ordinaires: Array<[string, () => Promise<unknown>]> = [
  ['actionUnsuspendTenant', () => actions.actionUnsuspendTenant(ID)],
  ['actionRestoreTenant', () => actions.actionRestoreTenant(ID)],
  ['actionUnbanAdminUser', () => actions.actionUnbanAdminUser(ID)],
  ['actionRestoreAdminUser', () => actions.actionRestoreAdminUser(ID)],
];

beforeEach(() => {
  vi.clearAllMocks();
  requireSuperAdmin.mockResolvedValue({ user: { id: 'u1', email: 'a@b.c' } });
});

describe('actions plateforme: fenetre de 15 min pour les gestes sensibles', () => {
  it.each(sensibles)('%s exige un code de moins de 15 min', async (_nom, appel) => {
    await appel();
    expect(requireSuperAdmin).toHaveBeenCalledWith(QUINZE_MIN);
  });

  it.each(ordinaires)(
    '%s garde la fenetre par defaut (12 h), temoin negatif',
    async (_nom, appel) => {
      await appel();
      expect(requireSuperAdmin).toHaveBeenCalledWith();
    },
  );

  it.each([...sensibles, ...ordinaires])(
    '%s: un refus de reverification remonte avec son code, rien n est ecrit',
    async (_nom, appel) => {
      requireSuperAdmin.mockRejectedValue(
        new AuthError('Reverification requise', 403, 'reverification_requise'),
      );
      const res = await appel();
      expect(res).toEqual({ error: 'Reverification requise', code: 'reverification_requise' });
      for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
    },
  );

  it('un refus ordinaire (non super administrateur) ne porte pas de code', async () => {
    requireSuperAdmin.mockRejectedValue(new AuthError('Acces refuse', 403));
    expect(await actions.actionSuspendTenant(ID)).toEqual({
      error: 'Acces refuse',
      code: undefined,
    });
  });
});

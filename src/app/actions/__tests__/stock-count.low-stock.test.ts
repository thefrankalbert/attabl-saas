import { describe, expect, it, vi } from 'vitest';

const { check, commit } = vi.hoisted(() => ({ check: vi.fn(), commit: vi.fn() }));
vi.mock('@/lib/inventory/schedule-low-stock-check', () => ({ scheduleLowStockCheck: check }));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(),
  TenantLockedError: class extends Error {},
}));
vi.mock('@/lib/plans/assert-feature', () => ({ isFeatureEntitled: async () => true }));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: async () => ({ supabase: {} }),
  AuthError: class extends Error {},
}));
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ commitStockCount: commit }),
}));

import { actionCommitStockCount } from '../stock-count';

const TENANT = '22222222-2222-4222-a222-222222222222';
const COUNT = '33333333-3333-4333-a333-333333333333';

describe('inventaire valide', () => {
  it('demande l alerte de stock, et rien si la validation echoue', async () => {
    commit.mockResolvedValueOnce(3);
    expect(await actionCommitStockCount(TENANT, COUNT)).toEqual({ success: true, data: 3 });
    expect(check).toHaveBeenCalledExactlyOnceWith(TENANT);

    commit.mockRejectedValueOnce(new Error('base'));
    await actionCommitStockCount(TENANT, COUNT);
    expect(check).toHaveBeenCalledOnce();
  });
});

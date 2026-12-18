import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getEffectiveLevels, meetsRequirement } from '@/lib/permissions';

// "Liberer la table": tenant from the session, floor permission, service-role
// write; refusal surfaced to the staff.

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const mockAuth = vi.fn();
class MockAuthError extends Error {}
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserWithTenant: (...a: unknown[]) => mockAuth(...a),
  AuthError: MockAuthError,
}));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({ assertTenantServing: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }));
const mockRelease = vi.fn();
const mockReleaseAssignment = vi.fn();
vi.mock('@/services/assignment.service', () => ({
  createAssignmentService: vi.fn(() => ({ releaseForTableNumber: mockReleaseAssignment })),
}));
const mockReleaseStale = vi.fn();
vi.mock('@/services/order.service', () => ({
  createOrderService: vi.fn(() => ({
    releaseTableSession: mockRelease,
    releaseStaleSessions: mockReleaseStale,
  })),
}));

describe('actionReleaseTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ tenantId: 'tenant-from-session' });
    mockRelease.mockResolvedValue(undefined);
    mockReleaseAssignment.mockResolvedValue(undefined);
  });

  // Audit de securite P1: liberer une table est un geste de salle. L'ancienne
  // exigence (`orders.take` OU `kitchen.track`) l'ouvrait a un cuisinier.
  it('requires orders.take (not kitchen.track alone) and uses the tenant of the session', async () => {
    const { actionReleaseTable } = await import('../table-release');
    const res = await actionReleaseTable('5', 'Salle 5');

    expect(mockAuth).toHaveBeenCalledWith('orders.take');
    // Temoin: l'exigence passee refuse un cuisinier et admet un serveur.
    const requirement = mockAuth.mock.calls[0][0];
    expect(meetsRequirement(getEffectiveLevels({ postes: ['cook'] }), requirement)).toBe(false);
    expect(meetsRequirement(getEffectiveLevels({ postes: ['waiter'] }), requirement)).toBe(true);
    expect(mockRelease).toHaveBeenCalledWith('tenant-from-session', '5', 'Salle 5');
    expect(res).toEqual({ success: true });
  });

  it('returns the refusal (money still due) instead of claiming success', async () => {
    const { ServiceError } = await import('@/services/errors');
    mockRelease.mockRejectedValue(new ServiceError('Encaissez d abord', 'CONFLICT'));
    const { actionReleaseTable } = await import('../table-release');

    expect(await actionReleaseTable('5')).toEqual({ success: false, error: 'Encaissez d abord' });
  });

  it('ends the table assignment once the session is closed (TZ-02)', async () => {
    const { actionReleaseTable } = await import('../table-release');
    await actionReleaseTable('5', 'Salle 5');
    expect(mockReleaseAssignment).toHaveBeenCalledWith('tenant-from-session', '5');
  });

  it('keeps the assignment when the release is refused (witness)', async () => {
    const { ServiceError } = await import('@/services/errors');
    mockRelease.mockRejectedValue(new ServiceError('Encaissez d abord', 'CONFLICT'));
    const { actionReleaseTable } = await import('../table-release');
    await actionReleaseTable('5');
    expect(mockReleaseAssignment).not.toHaveBeenCalled();
  });

  it('still reports success when only the assignment cleanup fails', async () => {
    mockRelease.mockResolvedValue(undefined);
    mockReleaseAssignment.mockRejectedValue(new Error('db down'));
    const { actionReleaseTable } = await import('../table-release');
    expect(await actionReleaseTable('5')).toEqual({ success: true });
  });

  it('rejects an empty table number without touching anything (witness)', async () => {
    const { actionReleaseTable } = await import('../table-release');
    expect((await actionReleaseTable('')).success).toBe(false);
    expect(mockRelease).not.toHaveBeenCalled();
  });
});

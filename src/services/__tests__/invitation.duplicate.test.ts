import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createInvitationService } from '../invitation.service';
import { ServiceError } from '../errors';

function fake(row: { id: string } | null, error: unknown = null) {
  const calls: [string, ...unknown[]][] = [];
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'gt', 'limit']) {
    q[m] = vi.fn((...a: unknown[]) => {
      calls.push([m, ...a]);
      return q;
    });
  }
  q.maybeSingle = () => Promise.resolve({ data: row, error });
  return { sb: { from: () => q } as unknown as SupabaseClient, calls };
}

describe('assertNoPendingDuplicate', () => {
  it('refuse (VALIDATION) quand une invitation valide attend deja cette adresse', async () => {
    const { sb, calls } = fake({ id: 'i1' });
    await expect(
      createInvitationService(sb).assertNoPendingDuplicate('t1', 'a@b.co'),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    // Les filtres exacts: restaurant, adresse, statut, non expiree.
    expect(calls).toContainEqual(['eq', 'tenant_id', 't1']);
    expect(calls).toContainEqual(['eq', 'email', 'a@b.co']);
    expect(calls).toContainEqual(['eq', 'status', 'pending']);
    expect(calls.some((c) => c[0] === 'gt' && c[1] === 'expires_at')).toBe(true);
  });
  it('passe quand rien n attend', async () => {
    const { sb } = fake(null);
    await expect(
      createInvitationService(sb).assertNoPendingDuplicate('t1', 'a@b.co'),
    ).resolves.toBeUndefined();
  });
  it('echec de lecture: INTERNAL (echec ferme)', async () => {
    const { sb } = fake(null, { message: 'x' });
    await expect(
      createInvitationService(sb).assertNoPendingDuplicate('t1', 'a@b.co'),
    ).rejects.toBeInstanceOf(ServiceError);
  });
});

import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPlanEnforcementService } from '../plan-enforcement.service';
import { ServiceError } from '../errors';
import type { Tenant } from '@/types/admin.types';

const FUTURE = new Date(Date.now() + 86_400_000).toISOString();
const PAST = new Date(Date.now() - 86_400_000).toISOString();

/** Fake minimal: admin_users renvoie `members`, invitations honore `.gt('expires_at', now)`. */
function fakeSupabase(members: number, invites: { expires_at: string }[]) {
  const chain = (initial: number) => {
    let count = initial;
    const obj: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'or', 'not']) obj[m] = vi.fn(() => obj);
    obj.gt = vi.fn((col: string, val: string) => {
      if (col === 'expires_at') count = invites.filter((i) => i.expires_at > val).length;
      return obj;
    });
    obj.then = (resolve: (v: unknown) => void) =>
      Promise.resolve({ count, error: null }).then(resolve);
    return obj;
  };
  return {
    from: vi.fn((t: string) => chain(t === 'invitations' ? invites.length : members)),
  } as unknown as SupabaseClient;
}

const starter = {
  id: 't1',
  subscription_plan: 'starter',
  subscription_status: 'active',
  trial_ends_at: null,
} as unknown as Tenant;
const trial = {
  ...starter,
  subscription_status: 'trial',
  trial_ends_at: FUTURE,
} as unknown as Tenant;
const opt = { countPendingInvitations: true };

describe('canAddStaff a la creation d invitation (places promises)', () => {
  it('refuse: 5 membres (starter = 5)', async () => {
    const svc = createPlanEnforcementService(fakeSupabase(5, []));
    await expect(svc.canAddStaff(starter, opt)).rejects.toThrow(ServiceError);
  });
  it('refuse: 4 membres + 1 invitation en attente', async () => {
    const svc = createPlanEnforcementService(fakeSupabase(4, [{ expires_at: FUTURE }]));
    await expect(svc.canAddStaff(starter, opt)).rejects.toThrow('Limite atteinte');
  });
  it('autorise: 4 membres + 1 invitation EXPIREE', async () => {
    const svc = createPlanEnforcementService(fakeSupabase(4, [{ expires_at: PAST }]));
    await expect(svc.canAddStaff(starter, opt)).resolves.toBeUndefined();
  });
  it('autorise: essai (offre Business, illimite) malgre 9 membres et invitations', async () => {
    const svc = createPlanEnforcementService(fakeSupabase(9, [{ expires_at: FUTURE }]));
    await expect(svc.canAddStaff(trial, opt)).resolves.toBeUndefined();
  });
  it('acceptation: ne compte pas les invitations mais refuse a 5 membres', async () => {
    await expect(
      createPlanEnforcementService(fakeSupabase(4, [{ expires_at: FUTURE }])).canAddStaff(starter),
    ).resolves.toBeUndefined();
    await expect(
      createPlanEnforcementService(fakeSupabase(5, [])).canAddStaff(starter),
    ).rejects.toThrow(ServiceError);
  });
});

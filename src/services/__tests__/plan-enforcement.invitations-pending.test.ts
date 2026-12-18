import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPlanEnforcementService } from '../plan-enforcement.service';
import { ServiceError } from '../errors';
import type { Tenant } from '@/types/admin.types';

const FUTURE = new Date(Date.now() + 86_400_000).toISOString();
const PAST = new Date(Date.now() - 86_400_000).toISOString();

type Row = Record<string, unknown>;

const hasPoste = (r: Row, poste: string) => ((r.postes as string[]) ?? []).includes(poste);
// '{owner}' -> 'owner'
const posteOf = (v: string) => v.replace(/[{}]/g, '');

/**
 * Faux client en memoire: chaque filtre (eq, is, gt, not, or) est REELLEMENT
 * applique aux lignes, donc retirer un filtre du service change le compte.
 */
function fakeSupabase(tables: { admin_users?: Row[]; invitations?: Row[] }) {
  const from = (table: 'admin_users' | 'invitations') => {
    let rows = [...(tables[table] ?? [])];
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = (c: string, v: unknown) => {
      rows = rows.filter((r) => r[c] === v);
      return q;
    };
    q.is = (c: string, v: unknown) => {
      rows = rows.filter((r) => (r[c] ?? null) === v);
      return q;
    };
    q.gt = (c: string, v: string) => {
      rows = rows.filter((r) => (r[c] as string) > v);
      return q;
    };
    q.not = (c: string, op: string, v: unknown) => {
      if (op === 'cs') rows = rows.filter((r) => !hasPoste(r, posteOf(v as string)));
      else if (op === 'is') rows = rows.filter((r) => r[c] !== v);
      return q;
    };
    q.or = (expr: string) => {
      const wanted = expr.split(',').map((e) => posteOf(e.split('.cs.')[1]));
      rows = rows.filter((r) => wanted.some((p) => hasPoste(r, p)));
      return q;
    };
    q.then = (resolve: (v: unknown) => void) =>
      Promise.resolve({ count: rows.length, error: null }).then(resolve);
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const member = (postes: string[], over: Row = {}): Row => ({
  tenant_id: 't1',
  is_active: true,
  deleted_at: null,
  is_super_admin: false,
  postes,
  ...over,
});
const invite = (postes: string[], over: Row = {}): Row => ({
  tenant_id: 't1',
  status: 'pending',
  expires_at: FUTURE,
  postes,
  ...over,
});
const staffMembers = (n: number) => Array.from({ length: n }, () => member(['cashier']));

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

describe('canAddStaff a la creation (places promises)', () => {
  it('refuse: 5 membres (starter = 5)', async () => {
    const svc = createPlanEnforcementService(fakeSupabase({ admin_users: staffMembers(5) }));
    await expect(svc.canAddStaff(starter, opt)).rejects.toThrow(ServiceError);
  });
  it('refuse: 4 membres + 1 invitation en attente', async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({ admin_users: staffMembers(4), invitations: [invite(['cashier'])] }),
    );
    await expect(svc.canAddStaff(starter, opt)).rejects.toThrow('Limite atteinte');
  });
  it('autorise: 4 membres + 1 invitation EXPIREE', async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({
        admin_users: staffMembers(4),
        invitations: [invite(['cashier'], { expires_at: PAST })],
      }),
    );
    await expect(svc.canAddStaff(starter, opt)).resolves.toBeUndefined();
  });
  it('autorise: 4 membres + 1 invitation deja acceptee (status)', async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({
        admin_users: staffMembers(4),
        invitations: [invite(['cashier'], { status: 'accepted' })],
      }),
    );
    await expect(svc.canAddStaff(starter, opt)).resolves.toBeUndefined();
  });
  it("autorise: 4 membres + 1 invitation d'un AUTRE restaurant (tenant_id)", async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({
        admin_users: staffMembers(4),
        invitations: [invite(['cashier'], { tenant_id: 'autre' })],
      }),
    );
    await expect(svc.canAddStaff(starter, opt)).resolves.toBeUndefined();
  });
  it('gerant = siege admin: une invitation gerant en attente ne prend pas de place personnel', async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({ admin_users: staffMembers(4), invitations: [invite(['manager'])] }),
      'admin',
    );
    await expect(svc.canAddStaff(starter, opt)).resolves.toBeUndefined();
  });
  it('autorise: essai (offre Business, illimite)', async () => {
    const svc = createPlanEnforcementService(
      fakeSupabase({ admin_users: staffMembers(9), invitations: [invite(['cashier'])] }),
    );
    await expect(svc.canAddStaff(trial, opt)).resolves.toBeUndefined();
  });
  it('acceptation: ne compte pas les invitations mais refuse a 5 membres', async () => {
    await expect(
      createPlanEnforcementService(
        fakeSupabase({ admin_users: staffMembers(4), invitations: [invite(['cashier'])] }),
      ).canAddStaff(starter),
    ).resolves.toBeUndefined();
    await expect(
      createPlanEnforcementService(fakeSupabase({ admin_users: staffMembers(5) })).canAddStaff(
        starter,
      ),
    ).rejects.toThrow(ServiceError);
  });
});

describe('canAddAdmin a la creation (places promises, gerant = siege admin)', () => {
  const adminSvc = (tables: Parameters<typeof fakeSupabase>[0]) =>
    createPlanEnforcementService(fakeSupabase(tables), 'admin');

  it('refuse: proprietaire en place (starter = 1 admin)', async () => {
    await expect(
      adminSvc({ admin_users: [member(['owner'])] }).canAddAdmin(starter, opt),
    ).rejects.toThrow(ServiceError);
  });
  it('refuse: 0 admin + 1 invitation gerant en attente', async () => {
    await expect(
      adminSvc({ invitations: [invite(['manager'])] }).canAddAdmin(starter, opt),
    ).rejects.toThrow('Limite atteinte');
  });
  it('autorise: 0 admin + 1 invitation gerant EXPIREE', async () => {
    await expect(
      adminSvc({ invitations: [invite(['manager'], { expires_at: PAST })] }).canAddAdmin(
        starter,
        opt,
      ),
    ).resolves.toBeUndefined();
  });
  it('autorise: invitation gerant acceptee ou d un autre restaurant', async () => {
    await expect(
      adminSvc({
        invitations: [
          invite(['manager'], { status: 'accepted' }),
          invite(['manager'], { tenant_id: 'autre' }),
        ],
      }).canAddAdmin(starter, opt),
    ).resolves.toBeUndefined();
  });
  it('autorise: une invitation personnel en attente ne prend pas de siege admin', async () => {
    await expect(
      adminSvc({ invitations: [invite(['cashier'])] }).canAddAdmin(starter, opt),
    ).resolves.toBeUndefined();
  });
});

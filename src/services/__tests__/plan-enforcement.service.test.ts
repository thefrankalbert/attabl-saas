import { describe, it, expect, vi } from 'vitest';
import {
  assertOrderFeaturesAllowed,
  createPlanEnforcementService,
  isAdminSeat,
  isSeatLimitError,
} from '../plan-enforcement.service';
import { getPlanLimits } from '@/lib/plans/features';
import { ServiceError } from '../errors';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Tenant } from '@/types/admin.types';

/**
 * Creates a chainable mock that resolves to the given result when awaited.
 * Supports any number of chained .select().eq().eq() calls.
 */
function chainable(result: { count?: number | null; error?: unknown; data?: unknown }) {
  const obj: Record<string, unknown> = {};
  // Every method returns the same chainable object
  obj.select = vi.fn(() => obj);
  obj.eq = vi.fn(() => obj);
  obj.is = vi.fn(() => obj);
  obj.in = vi.fn(() => obj);
  obj.gte = vi.fn(() => obj);
  obj.neq = vi.fn(() => obj);
  obj.or = vi.fn(() => obj);
  obj.not = vi.fn(() => obj);
  obj.single = vi.fn(() => Promise.resolve(result));
  // Make the chain itself thenable (await-able)
  obj.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
    Promise.resolve(result).then(resolve, reject);
  return obj;
}

function createMockSupabase(
  tableResults: Record<string, { count?: number | null; error?: unknown }>,
) {
  const tableChains: Record<string, ReturnType<typeof chainable>> = {};
  for (const [table, result] of Object.entries(tableResults)) {
    tableChains[table] = chainable(result);
  }

  return {
    from: vi.fn((table: string) => tableChains[table] || chainable({ count: 0, error: null })),
  } as unknown as SupabaseClient;
}

function makeTenant(overrides: Partial<Tenant> = {}): Tenant {
  return {
    id: 'tenant-1',
    name: 'Test Restaurant',
    slug: 'test-restaurant',
    subscription_plan: 'starter',
    subscription_status: 'active',
    trial_ends_at: null,
    ...overrides,
  } as Tenant;
}

describe('canAddAdmin', () => {
  it('allows when under limit', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 0, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddAdmin(makeTenant())).resolves.toBeUndefined();
  });

  it('throws VALIDATION when limit reached (starter = 1)', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 1, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddAdmin(makeTenant())).rejects.toThrow(ServiceError);
  });

  type Chain = {
    or: ReturnType<typeof vi.fn>;
    not: ReturnType<typeof vi.fn>;
    neq: ReturnType<typeof vi.fn>;
  };
  const firstChain = (supabase: SupabaseClient) =>
    (supabase.from as ReturnType<typeof vi.fn>).mock.results[0].value as Chain;

  it("managerSeat 'staff' (defaut): owner et ancien role admin comptent, pas le gerant", async () => {
    const supabase = createMockSupabase({ admin_users: { count: 0, error: null } });
    await createPlanEnforcementService(supabase).canAddAdmin(makeTenant());
    expect(firstChain(supabase).or).toHaveBeenCalledWith('postes.cs.{owner},role.eq.admin');
  });

  it("managerSeat 'admin': le gerant compte aussi comme administrateur", async () => {
    const supabase = createMockSupabase({ admin_users: { count: 0, error: null } });
    await createPlanEnforcementService(supabase, 'admin').canAddAdmin(makeTenant());
    expect(firstChain(supabase).or).toHaveBeenCalledWith(
      'postes.cs.{owner},postes.cs.{manager},role.eq.admin',
    );
  });

  it("managerSeat 'admin': la limite d'administrateurs mord (starter = 1, count = 1)", async () => {
    const supabase = createMockSupabase({ admin_users: { count: 1, error: null } });
    await expect(
      createPlanEnforcementService(supabase, 'admin').canAddAdmin(makeTenant()),
    ).rejects.toThrow(ServiceError);
  });

  it('uses pro limits during active trial', async () => {
    const trialTenant = makeTenant({
      subscription_status: 'trial',
      trial_ends_at: new Date(Date.now() + 86400000).toISOString(),
    });
    // Pro allows 2 admins, so 0 should be fine
    const supabase = createMockSupabase({
      admin_users: { count: 0, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddAdmin(trialTenant)).resolves.toBeUndefined();
  });

  it('throws INTERNAL on database error', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: null, error: { message: 'DB error' } },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddAdmin(makeTenant())).rejects.toThrow('vérification des limites');
  });
});

describe('canAddMenuItem', () => {
  it('never throws for starter (maxItems = -1, unlimited)', async () => {
    const supabase = createMockSupabase({
      menu_items: { count: 10000, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddMenuItem(makeTenant())).resolves.toBeUndefined();
  });

  it('allows when under limit', async () => {
    const supabase = createMockSupabase({
      menu_items: { count: 25, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddMenuItem(makeTenant())).resolves.toBeUndefined();
  });
});

describe('canAddStaff', () => {
  it('allows when under limit (starter = 5, count = 4)', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 4, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddStaff(makeTenant())).resolves.toBeUndefined();
  });

  it('throws VALIDATION when limit reached (starter = 5, count = 5)', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 5, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddStaff(makeTenant())).rejects.toThrow(ServiceError);
  });

  it('pro limit = 15, count = 15 throws', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 15, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddStaff(makeTenant({ subscription_plan: 'pro' }))).rejects.toThrow(
      ServiceError,
    );
  });

  it("managerSeat 'staff' (defaut): compte tout sauf owner, ancien admin et plateforme, gerant INCLUS", async () => {
    const supabase = createMockSupabase({ admin_users: { count: 0, error: null } });
    await createPlanEnforcementService(supabase).canAddStaff(makeTenant());
    const chain = (supabase.from as ReturnType<typeof vi.fn>).mock.results[0].value as {
      not: ReturnType<typeof vi.fn>;
      neq: ReturnType<typeof vi.fn>;
    };
    expect(chain.not).toHaveBeenCalledTimes(1);
    expect(chain.not).toHaveBeenCalledWith('postes', 'cs', '{owner}');
    expect(chain.neq).toHaveBeenCalledWith('role', 'admin');
    expect(chain.neq).toHaveBeenCalledWith('role', 'super_admin');
  });

  it("managerSeat 'admin': le gerant sort du compte du personnel", async () => {
    const supabase = createMockSupabase({ admin_users: { count: 0, error: null } });
    await createPlanEnforcementService(supabase, 'admin').canAddStaff(makeTenant());
    const chain = (supabase.from as ReturnType<typeof vi.fn>).mock.results[0].value as {
      not: ReturnType<typeof vi.fn>;
    };
    expect(chain.not).toHaveBeenCalledWith('postes', 'cs', '{owner}');
    expect(chain.not).toHaveBeenCalledWith('postes', 'cs', '{manager}');
  });

  it('business maxStaff = -1 -> never throws even at 500 staff', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 500, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(
      service.canAddStaff(makeTenant({ subscription_plan: 'business' })),
    ).resolves.toBeUndefined();
  });

  it('enterprise maxStaff = -1 -> never throws', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 9999, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(
      service.canAddStaff(makeTenant({ subscription_plan: 'enterprise' })),
    ).resolves.toBeUndefined();
  });

  it('throws INTERNAL on database error', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: null, error: { message: 'DB error' } },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddStaff(makeTenant())).rejects.toThrow('vérification des limites');
  });
});

describe('canAddVenue', () => {
  it('throws when venue limit reached (starter = 1)', async () => {
    const supabase = createMockSupabase({
      venues: { count: 1, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddVenue(makeTenant())).rejects.toThrow(ServiceError);
  });

  it('during the trial, the message talks about the trial, not the starter plan (C-080)', async () => {
    const supabase = createMockSupabase({ venues: { count: 50, error: null } });
    const service = createPlanEnforcementService(supabase);
    const tenant = makeTenant({
      subscription_status: 'trial',
      trial_ends_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    });
    await expect(service.canAddVenue(tenant)).rejects.toThrow(/pendant votre essai/);
    await expect(service.canAddVenue(tenant)).rejects.not.toThrow(/starter/);
  });
});

describe('canAddMenu', () => {
  it('never throws for starter (maxMenus = -1, unlimited)', async () => {
    const supabase = createMockSupabase({
      menus: { count: 999, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddMenu(makeTenant())).resolves.toBeUndefined();
  });
});

describe('unlimited limits (-1 guard)', () => {
  it('starter maxItems = -1 -> canAddMenuItem never throws even at 10000 items', async () => {
    const supabase = createMockSupabase({
      menu_items: { count: 10000, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddMenuItem(makeTenant())).resolves.toBeUndefined();
  });

  it('business maxAdmins = -1 -> canAddAdmin never throws', async () => {
    const supabase = createMockSupabase({
      admin_users: { count: 500, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(
      service.canAddAdmin(makeTenant({ subscription_plan: 'business' })),
    ).resolves.toBeUndefined();
  });

  it('enterprise -> canAddVenue never throws (maxVenues = -1)', async () => {
    const supabase = createMockSupabase({
      venues: { count: 9999, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(
      service.canAddVenue(makeTenant({ subscription_plan: 'enterprise' })),
    ).resolves.toBeUndefined();
  });

  it('starter maxItems = -1 -> canAddItems batch never throws', async () => {
    const supabase = createMockSupabase({
      menu_items: { count: 10000, error: null },
    });
    const service = createPlanEnforcementService(supabase);
    await expect(service.canAddItems(makeTenant(), 500)).resolves.toBeUndefined();
  });
});

/**
 * Audit des offres 2026-11-20: la garde commune des deux routes qui creent une
 * commande (vitrine et caisse) n'avait aucun test propre: elle etait simulee
 * partout. Chaque cas ci-dessous echoue si la ligne correspondante saute.
 */
describe('assertOrderFeaturesAllowed', () => {
  const limits = (plan: 'starter' | 'pro' | 'business') => getPlanLimits(plan, 'active', null);

  it('livraison et room service: refuses en Starter et Pro, ouverts en Business', () => {
    for (const service_type of ['delivery', 'room_service']) {
      expect(() => assertOrderFeaturesAllowed(limits('starter'), { service_type }, 'XOF')).toThrow(
        ServiceError,
      );
      expect(() => assertOrderFeaturesAllowed(limits('pro'), { service_type }, 'XOF')).toThrow(
        ServiceError,
      );
      expect(() =>
        assertOrderFeaturesAllowed(limits('business'), { service_type }, 'XOF'),
      ).not.toThrow();
    }
  });

  it('pourboire: refuse en Starter, ouvert en Pro', () => {
    expect(() => assertOrderFeaturesAllowed(limits('starter'), { tip_amount: 500 }, 'XOF')).toThrow(
      ServiceError,
    );
    expect(() =>
      assertOrderFeaturesAllowed(limits('pro'), { tip_amount: 500 }, 'XOF'),
    ).not.toThrow();
    expect(() =>
      assertOrderFeaturesAllowed(limits('starter'), { tip_amount: 0 }, 'XOF'),
    ).not.toThrow();
  });

  it('devise etrangere: refusee en Starter, ouverte en Pro; la devise du restaurant passe partout', () => {
    expect(() =>
      assertOrderFeaturesAllowed(limits('starter'), { display_currency: 'EUR' }, 'XOF'),
    ).toThrow(ServiceError);
    expect(() =>
      assertOrderFeaturesAllowed(limits('pro'), { display_currency: 'EUR' }, 'XOF'),
    ).not.toThrow();
    expect(() =>
      assertOrderFeaturesAllowed(limits('starter'), { display_currency: 'XOF' }, 'XOF'),
    ).not.toThrow();
  });

  it('sur place et a emporter: ouverts a tous les plans', () => {
    for (const service_type of ['dine_in', 'takeaway']) {
      expect(() =>
        assertOrderFeaturesAllowed(limits('starter'), { service_type }, 'XOF'),
      ).not.toThrow();
    }
  });
});

describe('isAdminSeat', () => {
  it("managerSeat 'staff' (defaut): seul le proprietaire occupe un siege", () => {
    expect(isAdminSeat(['owner'])).toBe(true);
    expect(isAdminSeat(['manager'])).toBe(false);
    expect(isAdminSeat(['waiter', 'cashier'])).toBe(false);
  });

  it("managerSeat 'admin': le gerant occupe un siege, le caissier non", () => {
    expect(isAdminSeat(['manager'], null, 'admin')).toBe(true);
    expect(isAdminSeat(['manager', 'cashier'], null, 'admin')).toBe(true);
    expect(isAdminSeat(['cashier'], null, 'admin')).toBe(false);
  });

  it("une ligne dont role vaut encore 'admin' occupe un siege dans les deux cas", () => {
    expect(isAdminSeat(['waiter'], 'admin', 'staff')).toBe(true);
    expect(isAdminSeat(['waiter'], 'admin', 'admin')).toBe(true);
    // temoin: sans l'ancien role, le meme poste n'occupe aucun siege
    expect(isAdminSeat(['waiter'], 'cashier', 'staff')).toBe(false);
  });
});

// B75: refus du declencheur de places (migration 20261205190000).
describe('isSeatLimitError', () => {
  it('reconnait le refus du declencheur de places', () => {
    expect(
      isSeatLimitError({ code: '23514', message: 'Seat limit reached (staff) for plan starter' }),
    ).toBe(true);
  });
  it('temoin: une autre contrainte CHECK (meme code 23514) n est pas un refus de place', () => {
    expect(isSeatLimitError({ code: '23514', message: 'new row violates check constraint' })).toBe(
      false,
    );
    expect(isSeatLimitError({ code: '23505', message: 'Seat limit reached' })).toBe(false);
    expect(isSeatLimitError(null)).toBe(false);
  });
});

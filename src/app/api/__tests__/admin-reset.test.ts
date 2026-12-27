import { describe, it, expect, vi, beforeEach } from 'vitest';

// Coupure du restaurant (A-02): la garde est simulee ici, ses refus sont testes
// dans tenant-lock-routes.test.ts.
vi.mock('@/lib/billing/tenant-lock-response', () => ({
  tenantLockResponse: vi.fn(async () => null),
}));

// /api/admin/reset efface les commandes, payees comprises, avec l'historique
// des paiements. Decision du 2026-11-09: seul le proprietaire touche a
// l'historique de l'argent. Un admin passait, sans permission fine a lui
// retirer.

const { mockAuth, mockRpc, mockInsert, mockFrom, filtres, mockOpenOrders, mockRestock } =
  vi.hoisted(() => {
    const mockInsert = vi.fn();
    // Commandes en cours lues avant l'effacement, avec les filtres demandes.
    const mockOpenOrders = vi.fn();
    const filtres: unknown[][] = [];
    const chaine = () => {
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'neq', 'or', 'order', 'limit', 'gt']) {
        c[m] = (...args: unknown[]) => {
          filtres.push([m, ...args]);
          return c;
        };
      }
      c.then = (ok: (v: unknown) => unknown) => ok(mockOpenOrders());
      return c;
    };
    return {
      mockAuth: vi.fn(),
      mockRpc: vi.fn(),
      mockInsert,
      filtres,
      mockOpenOrders,
      mockRestock: vi.fn(),
      mockFrom: vi.fn((table: string) => (table === 'orders' ? chaine() : { insert: mockInsert })),
    };
  });

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/rate-limit', () => ({
  adminResetLimiter: { check: vi.fn(() => Promise.resolve({ success: true })) },
  getClientIp: vi.fn(() => '127.0.0.1'),
}));
vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn(() => null) }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: mockRpc, from: mockFrom }),
}));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserWithTenant: () => mockAuth(),
  AuthError: class AuthError extends Error {},
}));

vi.mock('@/services/inventory.service', () => ({
  createInventoryService: () => ({ restockOrder: mockRestock }),
}));

import { POST } from '@/app/api/admin/reset/route';
import { getEffectiveLevels } from '@/lib/permissions';
import { claimsAal2, rpcConformes } from '@/lib/auth/__tests__/plateforme-fixtures';
import type { PermissionMap, Poste } from '@/types/permission.types';

function resetRequest(resetType = 'orders'): Request {
  return new Request('http://localhost/api/admin/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resetType, confirmationText: 'CONFIRMER SUPPRESSION' }),
  });
}

function as(poste: Poste, overrides?: PermissionMap): void {
  const member = { postes: [poste], permission_overrides: overrides ?? null };
  mockAuth.mockResolvedValue({
    tenantId: 'tenant-1',
    user: { id: 'user-1' },
    postes: member.postes,
    isOwner: poste === 'owner',
    levels: getEffectiveLevels(member),
  });
}

describe('POST /api/admin/reset - reserve au proprietaire', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: { orders_deleted: 3 }, error: null });
    mockInsert.mockResolvedValue({ error: null });
    mockOpenOrders.mockReturnValue({ data: [], error: null });
    mockRestock.mockResolvedValue(1);
  });

  it.each(['manager', 'cashier', 'chef', 'waiter'] as const)(
    'refuse le poste %s',
    async (poste) => {
      as(poste);
      const res = await POST(resetRequest());
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    },
  );

  it('refuse un gerant meme avec tous les droits d argent accordes (proprietaire seulement)', async () => {
    as('manager', { 'billing.manage': true, 'team.manage': true });
    const res = await POST(resetRequest());
    expect(res.status).toBe(403);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('laisse le proprietaire reinitialiser son restaurant', async () => {
    as('owner');
    const res = await POST(resetRequest());
    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith('reset_tenant_data', {
      p_tenant_id: 'tenant-1',
      p_reset_type: 'orders',
    });
  });

  it.each(['orders', 'all'])('%s : rend le stock avant d effacer, page par page', async (type) => {
    as('owner');
    filtres.length = 0;
    const ordre: string[] = [];
    mockOpenOrders
      .mockReturnValueOnce({
        data: Array.from({ length: 500 }, (_, i) => ({ id: `o-${i}` })),
        error: null,
      })
      .mockReturnValueOnce({ data: [{ id: 'o-500' }], error: null });
    mockRestock.mockImplementation(async (id: string) => ordre.push(id));
    mockRpc.mockImplementation(async () => {
      ordre.push('effacement');
      return { data: {}, error: null };
    });
    expect((await POST(resetRequest(type))).status).toBe(200);
    expect(ordre).toHaveLength(502);
    expect(ordre.at(-1)).toBe('effacement');
    expect(mockRestock).toHaveBeenCalledWith('o-500', 'tenant-1', 'user-1');
    expect(filtres).toContainEqual(['gt', 'id', 'o-499']);
    // Impayee ou annulee, sans limite d'age ; payee : la deduction reste.
    expect(filtres).toContainEqual(['eq', 'tenant_id', 'tenant-1']);
    expect(filtres).toContainEqual(['neq', 'status', 'delivered']);
    expect(filtres).toContainEqual([
      'or',
      'status.eq.cancelled,payment_status.is.null,payment_status.eq.pending',
    ]);
  });

  it('statistics : seulement les annulees, le servi reste consomme', async () => {
    as('owner');
    filtres.length = 0;
    mockOpenOrders.mockReturnValue({ data: [{ id: 'o-1' }], error: null });
    expect((await POST(resetRequest('statistics'))).status).toBe(200);
    expect(filtres).toContainEqual(['eq', 'status', 'cancelled']);
    expect(filtres.some(([m]) => m === 'or')).toBe(false);
    expect(mockRestock).toHaveBeenCalledTimes(1);
  });

  it.each(['lecture', 'remise'])('echec de la %s : rien n est efface', async (panne) => {
    as('owner');
    mockOpenOrders.mockReturnValue(
      panne === 'lecture'
        ? { data: null, error: { message: 'panne' } }
        : { data: [{ id: 'o-1' }], error: null },
    );
    mockRestock.mockRejectedValue(new Error('panne'));
    const res = await POST(resetRequest());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Rien n'a été effacé/);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('trace la demande AVANT l effacement, puis le bilan chiffre', async () => {
    as('owner');
    const ordre: string[] = [];
    mockInsert.mockImplementation(async (r: { metadata: { phase: string } }) => {
      ordre.push(`audit:${r.metadata.phase}`);
      return { error: null };
    });
    mockRpc.mockImplementation(async () => {
      ordre.push('effacement');
      return {
        data: { orders_deleted: 3, items_deleted: 7, movements_deleted: 0, coupons_reset: 0 },
        error: null,
      };
    });
    const res = await POST(resetRequest());
    expect(res.status).toBe(200);
    expect(ordre).toEqual(['audit:demandee', 'effacement', 'audit:effectuee']);
    expect(mockFrom).toHaveBeenCalledWith('audit_log');
    expect(mockInsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tenant_id: 'tenant-1',
        user_id: 'user-1',
        user_role: 'owner',
        action: 'delete',
        entity_type: 'order',
        metadata: expect.objectContaining({
          operation: 'reset_tenant_data',
          resetType: 'orders',
          ordersDeleted: 3,
          itemsDeleted: 7,
        }),
      }),
    );
  });

  it('n efface RIEN si la trace d audit ne peut pas etre ecrite', async () => {
    as('owner');
    mockInsert.mockResolvedValue({ error: { message: 'refus' } });
    const res = await POST(resetRequest());
    expect(res.status).toBe(500);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('effacement en echec: seule la demande est tracee, pas de bilan (temoin)', async () => {
    as('owner');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const res = await POST(resetRequest());
    expect(res.status).toBe(500);
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ phase: 'demandee' }) }),
    );
  });
});

describe('POST /api/admin/reset - proprietaire VIRTUEL (super administrateur non membre)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: { orders_deleted: 3 }, error: null });
    mockInsert.mockResolvedValue({ error: null });
  });

  /** Super administrateur resolu en proprietaire virtuel, dernier code TOTP il y a `age` secondes. */
  function virtuel(age: number, conformes: boolean = true): void {
    const member = { postes: ['owner' as Poste], permission_overrides: null };
    mockAuth.mockResolvedValue({
      tenantId: 'tenant-1',
      user: { id: 'super-1' },
      postes: member.postes,
      isOwner: true,
      levels: getEffectiveLevels(member),
      estProprietaireVirtuel: true,
      supabase: {
        auth: { getClaims: async () => ({ data: { claims: claimsAal2(age) }, error: null }) },
        rpc: rpcConformes(conformes),
      },
    });
  }

  it('code de 14 min: la remise a zero passe (temoin positif)', async () => {
    virtuel(14 * 60);
    const res = await POST(resetRequest());
    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalled();
  });

  it('code de 16 min (pourtant dans les 12 h): 403 reverification_requise, RIEN d efface', async () => {
    virtuel(16 * 60);
    const res = await POST(resetRequest());
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'reverification_requise' });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('facteur non approuve: 403 sans code de reverification, rien d efface', async () => {
    virtuel(10, false);
    const res = await POST(resetRequest());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBeUndefined();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('temoin negatif: un vrai proprietaire n est pas soumis a la fenetre de 15 min', async () => {
    as('owner');
    const res = await POST(resetRequest());
    expect(res.status).toBe(200);
  });
});

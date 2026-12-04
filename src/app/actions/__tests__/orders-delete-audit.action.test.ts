import { describe, it, expect, vi, beforeEach } from 'vitest';

// Regression haute du contre-audit 2026-12-04: une suppression groupee (jusqu'a
// 200 commandes, selection cumulee entre pages) ecrit un instantane financier
// qui depassait 16 Kio au-dela d'environ 65 commandes, et la fonction de
// journal le refusait en silence. Le journal s'ecrit maintenant par le serveur
// (client service_role), sans borne de taille: la ligne doit etre ecrite.
// Ici le VRAI service d'audit tourne; seuls les clients Supabase sont simules.

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(async () => undefined),
  TenantLockedError: class TenantLockedError extends Error {},
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: vi.fn(async () => true),
  MFA_REQUIRED_MESSAGE: 'mfa',
}));
vi.mock('@/lib/auth/resolve-admin-permission', () => ({
  resolveAdminPermission: vi.fn(async () => ({ allowed: true, postes: ['manager'] })),
}));

const { auditInsert, auditFrom, state } = vi.hoisted(() => {
  const auditInsert = vi.fn(async () => ({ error: null }));
  return {
    auditInsert,
    auditFrom: vi.fn(() => ({ insert: auditInsert })),
    state: { orders: [] as Array<Record<string, unknown>> },
  };
});

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: auditFrom }),
}));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'u-1', email: 'g@r.test' } }, error: null }),
    },
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'in', 'limit']) c[m] = vi.fn(() => c);
      const rows = table === 'orders' ? state.orders : [];
      c.then = (ok: (v: { data: unknown; error: unknown }) => unknown) =>
        ok({ data: rows, error: null });
      c.delete = vi.fn(() => ({
        in: async () => ({ error: null, count: state.orders.length }),
      }));
      return c;
    },
  })),
}));

import { actionDeleteOrders } from '@/app/actions/orders';

function orderId(i: number): string {
  return `33333333-3333-4333-a333-${String(i).padStart(12, '0')}`;
}

describe('actionDeleteOrders: le journal d une suppression de 200 commandes est ecrit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.orders = Array.from({ length: 200 }, (_, i) => ({
      id: orderId(i),
      tenant_id: TENANT_ID,
      order_number: `CMD-20261204-${String(i).padStart(3, '0')}`,
      status: 'cancelled',
      payment_status: 'pending',
      total: 12500,
      tip_amount: 0,
      paid_at: null,
    }));
  });

  it('200 commandes: une ligne d audit ecrite par le serveur, instantane complet', async () => {
    const res = await actionDeleteOrders(state.orders.map((o) => o.id as string));
    expect(res.success).toBe(true);
    expect(auditFrom).toHaveBeenCalledWith('audit_log');
    expect(auditInsert).toHaveBeenCalledTimes(1);
    const calls = auditInsert.mock.calls as unknown as Array<
      [
        {
          tenant_id: string;
          user_id: string;
          user_role: string | null;
          old_data: { orders: unknown[] };
        },
      ]
    >;
    const row = calls[0][0];
    expect(row.tenant_id).toBe(TENANT_ID);
    expect(row.user_id).toBe('u-1');
    // Ecrit par service_role: le poste vient de l'action, pas du declencheur.
    expect(row.user_role).toBe('manager');
    expect(row.old_data.orders).toHaveLength(200);
    // L'instantane depasse largement l'ancienne borne de 16 Kio: il est ecrit.
    expect(JSON.stringify(row.old_data).length).toBeGreaterThan(16384);
  });
});

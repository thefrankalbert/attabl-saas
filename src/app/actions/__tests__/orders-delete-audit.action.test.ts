import { describe, it, expect, vi, beforeEach } from 'vitest';

// Le journal d'une suppression est ecrit par la base, dans la meme transaction
// (declencheur trg_journal_commandes_supprimees, prouve par
// supabase/tests/rls/journal_commandes_supprimees.test.sql). L'action ne doit
// donc pas ecrire la sienne : la ligne serait en double.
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
  resolveAdminPermission: vi.fn(async () => ({ allowed: true })),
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
  createAdminClient: () => ({ from: auditFrom, rpc: async () => ({ data: 0, error: null }) }),
}));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }),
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

describe('actionDeleteOrders: le journal est ecrit par la base seule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.orders = Array.from({ length: 200 }, (_, i) => ({
      id: orderId(i),
      tenant_id: TENANT_ID,
      payment_status: 'pending',
      // Deja annulees : une commande encore ouverte laisse en plus la trace de
      // son annulation (orders-delete-stock.action.test.ts).
      status: 'cancelled',
    }));
  });

  it('200 commandes supprimees: l action n ecrit aucune ligne d audit', async () => {
    const res = await actionDeleteOrders(state.orders.map((o) => o.id as string));
    expect(res).toEqual({ success: true, deletedCount: 200 });
    expect(auditFrom).not.toHaveBeenCalled();
    expect(auditInsert).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
import { applyPosPayment } from '@/app/api/orders/pos/apply-pos-payment';

/** La base refuse la cle (autre moyen) ; `row` = la commande relue ensuite. */
const run = (row: { payment_status: string } | null, readError: unknown = null) => {
  const eq = vi.fn();
  const query = {
    select: () => query,
    eq,
    maybeSingle: async () => ({ data: row, error: readError }),
  };
  eq.mockReturnValue(query);
  const client = {
    rpc: async () => ({ data: null, error: { code: '22023', hint: 'cle_autre_geste' } }),
    from: () => query,
  };
  return {
    eq,
    result: applyPosPayment(client as never, 'o1', 't1', 'card', null, 'k1'),
  };
};

describe('vente rejouee avec un autre moyen (reponse perdue)', () => {
  it('deja payee : le dit, la caisse ne reclame pas l argent une seconde fois', async () => {
    const { eq, result } = run({ payment_status: 'paid' });
    expect(await result).toEqual({ outcome: 'paid' });
    expect(eq).toHaveBeenCalledWith('tenant_id', 't1');
  });

  it('pas encore soldee : refus definitif avec sa raison', async () => {
    const { result } = run({ payment_status: 'partial' });
    expect(await result).toMatchObject({ outcome: 'not_payable' });
  });

  it('commande illisible : a reessayer, jamais annoncee non payee', async () => {
    const { result } = run(null, { code: '08006' });
    expect(await result).toEqual({ outcome: 'failed' });
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
import { applyPosPayment } from '@/app/api/orders/pos/apply-pos-payment';

/** La base refuse la cle (autre moyen) ; `row` = la commande relue ensuite. */
const run = (
  row: { payment_status: string; payment_method?: string } | null,
  readError: unknown = null,
  rpcAnswer: unknown = { data: null, error: { code: '22023', hint: 'cle_autre_geste' } },
) => {
  const eq = vi.fn();
  const query = {
    select: () => query,
    eq,
    maybeSingle: async () => ({ data: row, error: readError }),
  };
  eq.mockReturnValue(query);
  const client = {
    rpc: async () => rpcAnswer,
    from: () => query,
  };
  return {
    eq,
    result: applyPosPayment(client as never, 'o1', 't1', 'card', null, 'k1'),
  };
};

describe('vente rejouee avec un autre moyen (reponse perdue)', () => {
  it('deja payee : le dit, la caisse ne reclame pas l argent une seconde fois', async () => {
    const { eq, result } = run({ payment_status: 'paid', payment_method: 'cash' });
    expect(await result).toEqual({ outcome: 'paid', recordedMethod: 'cash' });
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

  it('base d avant la migration (rejeu accepte sans rien inscrire) : le moyen inscrit est dit aussi', async () => {
    const replay = { data: { inserted: false, payment_status: 'paid' }, error: null };
    const other = run({ payment_status: 'paid', payment_method: 'cash' }, null, replay);
    expect(await other.result).toEqual({ outcome: 'paid', recordedMethod: 'cash' });
    const same = run({ payment_status: 'paid', payment_method: 'card' }, null, replay);
    expect(await same.result).toEqual({ outcome: 'paid' });
  });
});

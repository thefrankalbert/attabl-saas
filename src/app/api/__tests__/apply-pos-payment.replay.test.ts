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

describe('vente envoyee plus tard : jamais plus que l argent recu', () => {
  const send = async (answers: unknown[], collected: number | null, booked: number | null = 0) => {
    const rpc = vi.fn();
    answers.forEach((answer) => rpc.mockResolvedValueOnce(answer));
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => ({
        data: { payment_status: 'paid', payment_method: 'cash', amount: booked },
        error: null,
      }),
    };
    const result = await applyPosPayment(
      { rpc, from: () => chain } as never,
      'o1',
      't1',
      'cash',
      'm1',
      'k1',
      null,
      null,
      collected,
    );
    return { result, amounts: rpc.mock.calls.map((call) => call[1].p_amount) };
  };
  const row = (over: object) => ({
    data: { inserted: true, payment_id: 'p1', ...over },
    error: null,
  });
  const TOO_MUCH = { data: null, error: { code: '22023', hint: 'payments_bound_balance' } };

  it('prix monte : 5 000 inscrits, 500 restent dus', async () => {
    const { result, amounts } = await send(
      [row({ payment_status: 'partial', due: 5500, net: 5000 })],
      5000,
    );
    expect(amounts).toEqual([5000]);
    expect(result).toEqual({ outcome: 'partial', due: 500 });
  });

  it('meme vente renvoyee : sa ligne est retrouvee, le reste est redit', async () => {
    const { result } = await send(
      [row({ inserted: false, payment_status: 'partial', due: 5500, net: 5000 })],
      5000,
    );
    expect(result).toEqual({ outcome: 'partial', due: 500 });
  });

  it('prix baisse : soldee au prix du jour, le trop-percu est dit', async () => {
    const { result, amounts } = await send(
      [TOO_MUCH, row({ payment_status: 'paid', due: 4500, net: 4500 })],
      5000,
    );
    expect(amounts).toEqual([5000, null]);
    expect(result).toEqual({ outcome: 'paid', excess: 500 });
  });

  it('prix inchange : soldee, aucun ecart', async () => {
    const { result } = await send([row({ payment_status: 'paid', due: 5000, net: 5000 })], 5000);
    expect(result).toEqual({ outcome: 'paid' });
  });

  it('temoin : un acompte pris par un AUTRE geste n est pas pris pour le notre', async () => {
    const { result } = await send(
      [row({ inserted: false, payment_id: null, payment_status: 'partial', due: 5500, net: 3000 })],
      5000,
    );
    expect(result).toEqual({ outcome: 'not_payable' });
  });

  it('sans somme recue, un depassement reste un refus, jamais un second essai', async () => {
    const { result, amounts } = await send([TOO_MUCH], null);
    expect(amounts).toEqual([null]);
    expect(result).toMatchObject({ outcome: 'not_payable' });
  });

  const REPLAYED = { data: null, error: { code: '22023', hint: 'cle_autre_geste' } };
  it('reponse perdue puis renvoi : le trop-percu est encore dit', async () => {
    const { result } = await send([REPLAYED], 5000, 4500);
    expect(result).toEqual({ outcome: 'paid', excess: 500 });
  });

  it('premier envoi inscrit au prix du jour : la caisse dit ce qui depasse l argent recu', async () => {
    const { result } = await send([REPLAYED], 5000, 5500);
    expect(result).toEqual({ outcome: 'paid', overbooked: 500 });
  });

  it('somme inscrite illisible : ne dit pas que tout est regle', async () => {
    const { result } = await send([REPLAYED], 5000, null);
    expect(result).toEqual({ outcome: 'failed' });
  });
});

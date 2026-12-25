import { describe, expect, it } from 'vitest';
import { buildTableBill, type TableOrderRow } from '../order/table-bill';

function order(id: string, over: Partial<TableOrderRow> = {}): TableOrderRow {
  return {
    id,
    order_number: id,
    created_at: '2026-12-24T12:00:00Z',
    service_type: 'dine_in',
    status: 'pending',
    awaiting_validation: false,
    payment_status: 'pending',
    total: 5000,
    tip_amount: 0,
    order_items: [],
    ...over,
  };
}
const pay = (order_id: string, amount: number, status = 'completed') => ({
  order_id,
  amount,
  status,
});

describe('buildTableBill', () => {
  it('table sans commande : rien, reste 0', () => {
    expect(buildTableBill([], [])).toEqual({ orders: [], remaining: 0 });
  });

  it('commande QR a valider : signalee', () => {
    const bill = buildTableBill([order('a', { awaiting_validation: true }), order('b')], []);
    expect(bill.orders.map((o) => o.awaitingValidation)).toEqual([true, false]);
  });

  it('statut de paiement absent : due en entier, comme une commande a payer', () => {
    const bill = buildTableBill([order('a', { payment_status: null, status: 'served' })], []);
    expect(bill.orders[0].paymentStatus).toBe('pending');
    expect(bill.remaining).toBe(5000);
  });

  it('servie et non payee : elle reste affichee et due', () => {
    const bill = buildTableBill([order('a', { status: 'delivered' })], []);
    expect(bill.orders).toHaveLength(1);
    expect(bill.orders[0].served).toBe(true);
    expect(bill.remaining).toBe(5000);
  });

  it('deux commandes : la plus ancienne d abord, restes additionnes', () => {
    const bill = buildTableBill(
      [order('b', { created_at: '2026-12-24T13:00:00Z', total: 2000 }), order('a')],
      [],
    );
    expect(bill.orders.map((o) => o.id)).toEqual(['a', 'b']);
    expect(bill.remaining).toBe(7000);
  });

  it('payee en partie : versements moins remboursements, d elle seule', () => {
    const bill = buildTableBill(
      [order('a', { payment_status: 'partial', status: 'served' })],
      [pay('a', 3000), pay('a', 1000, 'refunded'), pay('x', 900)],
    );
    expect(bill.orders[0]).toMatchObject({ paid: 2000, remaining: 3000 });
  });

  it('payee en partie sans versement lisible : inconnu, jamais devine', () => {
    const bill = buildTableBill([order('a', { payment_status: 'partial' }), order('b')], []);
    expect(bill.orders[0]).toMatchObject({ paid: null, remaining: null });
    expect(bill.remaining).toBeNull();
  });

  it('total enregistre et pourboire, jamais les prix des lignes', () => {
    const bill = buildTableBill(
      [
        order('a', {
          total: 5310,
          tip_amount: 500,
          order_items: [
            {
              id: 'i',
              item_name: 'Capitaine',
              quantity: 2,
              modifiers: [{ name: 'Alloco', price: 5 }, null],
              customer_notes: 'Grand',
            },
          ],
        }),
      ],
      [],
    );
    expect(bill.remaining).toBe(5810);
    expect(bill.orders[0].items).toEqual([
      { id: 'i', name: 'Capitaine', quantity: 2, modifiers: [{ name: 'Alloco' }], notes: 'Grand' },
    ]);
  });

  it.each(['paid', 'comp', 'refunded'])('%s : visible tant que non servie, reste 0', (status) => {
    const rows = [order('a', { payment_status: status })];
    expect(buildTableBill(rows, [])).toMatchObject({ remaining: 0, orders: [{ remaining: 0 }] });
    rows[0].status = 'delivered';
    expect(buildTableBill(rows, []).orders).toEqual([]);
  });
});

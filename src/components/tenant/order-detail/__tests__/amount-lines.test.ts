import { describe, expect, it } from 'vitest';
import { amountLines } from '../order-detail-data';

const none = { tip_amount: 0, tax_amount: 0, service_charge_amount: 0, discount_amount: 0 };
const sum = (subtotal: number, lines: { amount: number }[]) =>
  lines.reduce((s, l) => s + l.amount, subtotal);

describe('amountLines', () => {
  it('shows the VAT that takes 1 180 to 1 392', () => {
    const lines = amountLines({ ...none, total: 1392, tax_amount: 212 }, 1180);
    expect(lines).toEqual([{ key: 'tax', amount: 212 }]);
  });

  it('every amount: the lines add up to the total, tip included', () => {
    const order = {
      total: 11520,
      service_charge_amount: 900,
      tax_amount: 1620,
      discount_amount: 1000,
      tip_amount: 500,
    };
    const lines = amountLines(order, 10000);
    expect(lines.map((l) => l.key)).toEqual(['serviceCharge', 'tax', 'discount', 'tip']);
    expect(sum(10000, lines)).toBe(12020);
  });

  it('no line when the total is the subtotal', () => {
    expect(amountLines({ ...none, total: 5000 }, 5000)).toEqual([]);
  });

  it('an older order without details still adds up', () => {
    const lines = amountLines({ ...none, total: 5900 }, 5000);
    expect(lines).toEqual([{ key: 'receiptAdjustments', amount: 900 }]);
  });

  it('cents leave no phantom line', () => {
    const lines = amountLines({ ...none, total: 0.3, tax_amount: 0.1 }, 0.2);
    expect(lines.map((l) => l.key)).toEqual(['tax']);
  });
});

import { describe, it, expect } from 'vitest';
import { formatCurrency, formatUnitCost } from '../currency';

/**
 * Stock battery (plan stock-batterie-tests.md), cases 30 and 31: values are
 * kept at 4 decimals in the ledger and rounded ONLY when shown, to the franc
 * for FCFA and to the cent for a currency with cents.
 */
describe('stock values on screen', () => {
  it('case 31: one omelette in EUR costs 0.39725 EUR, shown 0,40 EUR', () => {
    const cost = 3 * 0.12 + 0.015 * 2.4 + 2.5 * 0.0005;
    expect(cost).toBeCloseTo(0.39725, 10);
    expect(formatCurrency(cost, 'EUR')).toMatch(/^0,40\s€$/u);
  });

  it('case 31: a unit cost keeps up to 4 decimals (salt at 0,0005 EUR/g)', () => {
    expect(formatUnitCost(0.0005, 'EUR')).toMatch(/^0,0005\s€$/u);
  });

  it('case 30: in FCFA a value is rounded to the franc only when shown', () => {
    // 13 000 g of flour at 0.6231 F/g = 8 100.3 F in the ledger.
    expect(formatCurrency(13000 * 0.6231, 'XAF')).toMatch(/^8\s100\sFCFA$/u);
    expect(formatUnitCost(0.6231, 'XAF')).toMatch(/^0,6231\sFCFA$/u);
  });
});

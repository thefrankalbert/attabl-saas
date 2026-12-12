import { describe, it, expect } from 'vitest';
import { PLAN_AMOUNTS, approxPricePerDay } from '../pricing';

describe('approxPricePerDay', () => {
  it('arrondit au-dessus aux 50 FCFA (Pro mensuel 79 000 -> 2 650 et non 2 633)', () => {
    expect(approxPricePerDay(PLAN_AMOUNTS.pro.monthly)).toBe(2650);
  });

  it('ne tombe jamais sous le vrai cout (Business mensuel 149 000 -> 5 000 et non 4 950)', () => {
    expect(approxPricePerDay(PLAN_AMOUNTS.business.monthly)).toBe(5000);
    for (const plan of Object.values(PLAN_AMOUNTS)) {
      for (const montant of Object.values(plan)) {
        expect(approxPricePerDay(montant) * 30).toBeGreaterThanOrEqual(montant);
      }
    }
  });

  it('rend un multiple de 50 pour chaque plan et chaque periode', () => {
    for (const plan of Object.values(PLAN_AMOUNTS)) {
      for (const montant of Object.values(plan)) {
        expect(approxPricePerDay(montant) % 50).toBe(0);
      }
    }
  });
});

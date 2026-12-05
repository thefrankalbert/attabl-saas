import { describe, it, expect } from 'vitest';
import { progressPercent } from '../progress';

describe('progressPercent', () => {
  it('arrondit a l entier inferieur', () => {
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(2, 3)).toBe(66);
    expect(progressPercent(5, 10)).toBe(50);
  });

  it('jamais 100 avant la limite (cas limite 199/200)', () => {
    expect(progressPercent(199, 200)).toBe(99);
    expect(progressPercent(7, 8)).toBe(87);
    expect(progressPercent(200, 200)).toBe(100);
  });

  it('sans erreur de virgule flottante: 29/100 vaut 29, pas 28', () => {
    expect(progressPercent(29, 100)).toBe(29);
    expect(progressPercent(57, 100)).toBe(57);
    expect(progressPercent(29, 50)).toBe(58);
  });

  it('borne a 0 et 100', () => {
    expect(progressPercent(0, 8)).toBe(0);
    expect(progressPercent(8, 8)).toBe(100);
    expect(progressPercent(9, 8)).toBe(100);
    expect(progressPercent(-1, 8)).toBe(0);
  });

  it('temoin: sans total il n y a rien a mesurer', () => {
    expect(progressPercent(0, 0)).toBeNull();
    expect(progressPercent(3, 0)).toBeNull();
    expect(progressPercent(3, -2)).toBeNull();
    expect(progressPercent(Number.NaN, 4)).toBeNull();
  });
});

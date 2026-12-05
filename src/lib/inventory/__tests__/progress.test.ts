import { describe, it, expect } from 'vitest';
import { progressPercent } from '../progress';

describe('progressPercent', () => {
  it('arrondit a l entier', () => {
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(2, 3)).toBe(67);
    expect(progressPercent(5, 10)).toBe(50);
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

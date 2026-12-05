import { describe, expect, it } from 'vitest';
import { couponDisplayStatus, couponUsagePercent } from '../coupon-display';

const NOW = new Date('2026-12-05T12:00:00Z');
const base = {
  is_active: true,
  valid_from: null,
  valid_until: null,
  current_uses: 0,
  max_uses: null,
};

describe('couponUsagePercent', () => {
  it('renvoie null sans limite', () => {
    expect(couponUsagePercent({ current_uses: 5, max_uses: null })).toBeNull();
    expect(couponUsagePercent({ current_uses: 5, max_uses: 0 })).toBeNull();
  });
  it('arrondit et borne entre 0 et 100', () => {
    expect(couponUsagePercent({ current_uses: 1, max_uses: 3 })).toBe(33);
    expect(couponUsagePercent({ current_uses: 0, max_uses: 10 })).toBe(0);
    expect(couponUsagePercent({ current_uses: 12, max_uses: 10 })).toBe(100);
  });
  it('199/200 reste a 99 (jamais 100 avant le quota)', () => {
    expect(couponUsagePercent({ current_uses: 199, max_uses: 200 })).toBe(99);
    expect(couponUsagePercent({ current_uses: 200, max_uses: 200 })).toBe(100);
  });
});

describe('couponDisplayStatus', () => {
  it('actif par defaut', () => {
    expect(couponDisplayStatus(base, NOW)).toBe('active');
  });
  it('la desactivation prime sur le reste', () => {
    expect(
      couponDisplayStatus({ ...base, is_active: false, valid_until: '2020-01-01T00:00:00Z' }, NOW),
    ).toBe('inactive');
  });
  it('planifie, expire, epuise', () => {
    expect(couponDisplayStatus({ ...base, valid_from: '2027-01-01T00:00:00Z' }, NOW)).toBe(
      'scheduled',
    );
    expect(couponDisplayStatus({ ...base, valid_until: '2026-01-01T00:00:00Z' }, NOW)).toBe(
      'expired',
    );
    expect(couponDisplayStatus({ ...base, current_uses: 10, max_uses: 10 }, NOW)).toBe('exhausted');
  });
  it('199/200 reste actif, 200/200 est epuise', () => {
    expect(couponDisplayStatus({ ...base, current_uses: 199, max_uses: 200 }, NOW)).toBe('active');
    expect(couponDisplayStatus({ ...base, current_uses: 200, max_uses: 200 }, NOW)).toBe(
      'exhausted',
    );
  });
  it('temoin negatif: dates valides et quota restant restent actifs', () => {
    expect(
      couponDisplayStatus(
        {
          ...base,
          valid_from: '2026-01-01T00:00:00Z',
          valid_until: '2027-01-01T00:00:00Z',
          current_uses: 9,
          max_uses: 10,
        },
        NOW,
      ),
    ).toBe('active');
  });
});

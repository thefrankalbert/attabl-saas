import { describe, it, expect } from 'vitest';
import { roundQuantity, formatQuantity } from '../quantity-format';

describe('roundQuantity', () => {
  it('supprime la queue de virgule flottante (12 - 13.225)', () => {
    expect(12 - 13.225).not.toBe(-1.225);
    expect(roundQuantity(12 - 13.225)).toBe(-1.225);
  });

  it('garde 3 decimales', () => {
    expect(roundQuantity(0.123)).toBe(0.123);
    expect(roundQuantity(0.1234)).toBe(0.123);
    expect(roundQuantity(0.1236)).toBe(0.124);
  });

  it('ne renvoie jamais -0 ni NaN', () => {
    expect(Object.is(roundQuantity(-0.0001), 0)).toBe(true);
    expect(roundQuantity(Number.NaN)).toBe(0);
    expect(roundQuantity(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('formatQuantity', () => {
  it('affiche jusqu a 3 decimales sans zeros inutiles', () => {
    expect(formatQuantity(0.123, 'en-US')).toBe('0.123');
    expect(formatQuantity(12, 'en-US')).toBe('12');
    expect(formatQuantity(2.5, 'en-US')).toBe('2.5');
    expect(formatQuantity(13.2250000001, 'en-US')).toBe('13.225');
  });

  it('arrondit l ecart d un comptage', () => {
    expect(formatQuantity(12 - 13.225, 'en-US')).toBe('-1.225');
  });

  it('cas 30 du stock : en francais, la virgule, comme l historique et les exports', () => {
    // "2.985 L" se lit deux mille neuf cent quatre-vingt-cinq litres en francais.
    expect(formatQuantity(2.985, 'fr-FR')).toBe('2,985');
    expect(formatQuantity(997.5, 'fr-FR')).toBe('997,5');
    expect(formatQuantity(1200, 'fr-FR')).toBe(
      (1200).toLocaleString('fr-FR', { maximumFractionDigits: 3 }),
    );
    expect(formatQuantity(-0.0001, 'fr-FR')).toBe('0');
  });
});

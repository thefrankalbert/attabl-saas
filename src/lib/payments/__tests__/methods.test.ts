import { describe, it, expect } from 'vitest';
import {
  ACTIVE_PAYMENT_METHOD_IDS,
  ALL_PAYMENT_METHOD_IDS,
  DEFAULT_PAYMENT_METHODS,
} from '../methods';

describe('moyens de paiement declares (D10)', () => {
  it('especes, carte et les quatre mobile money sont proposes en caisse', () => {
    expect([...ACTIVE_PAYMENT_METHOD_IDS].sort()).toEqual(
      ['card', 'cash', 'free_money', 'mtn_momo', 'orange_money', 'wave'].sort(),
    );
  });

  it('tous les moyens connus sont actifs, et le defaut les reprend', () => {
    expect(ACTIVE_PAYMENT_METHOD_IDS).toEqual(ALL_PAYMENT_METHOD_IDS);
    expect(DEFAULT_PAYMENT_METHODS).toEqual(ACTIVE_PAYMENT_METHOD_IDS);
  });

  it('temoin negatif: un moyen inconnu n est pas propose', () => {
    expect((ACTIVE_PAYMENT_METHOD_IDS as string[]).includes('bitcoin')).toBe(false);
  });
});

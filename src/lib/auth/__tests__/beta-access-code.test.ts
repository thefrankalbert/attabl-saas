import { describe, it, expect } from 'vitest';
import { isBetaAccessCodeValid } from '../beta-access-code';

describe('isBetaAccessCodeValid', () => {
  it('accepte le bon code', () => {
    expect(isBetaAccessCodeValid('abc123', 'abc123')).toBe(true);
  });

  it('refuse un code faux, plus long, plus court ou vide', () => {
    expect(isBetaAccessCodeValid('abc124', 'abc123')).toBe(false);
    expect(isBetaAccessCodeValid('abc1234', 'abc123')).toBe(false);
    expect(isBetaAccessCodeValid('abc', 'abc123')).toBe(false);
    expect(isBetaAccessCodeValid('', 'abc123')).toBe(false);
  });

  it('ne laisse jamais passer un code attendu vide', () => {
    expect(isBetaAccessCodeValid('', '')).toBe(false);
    expect(isBetaAccessCodeValid('x', '')).toBe(false);
  });
});

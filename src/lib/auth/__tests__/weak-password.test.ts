import { describe, it, expect } from 'vitest';
import { weakPasswordRefusal } from '../weak-password';

describe('weakPasswordRefusal', () => {
  it('weak_password avec la raison pwned', () => {
    expect(weakPasswordRefusal({ code: 'weak_password', reasons: ['length', 'pwned'] })).toEqual({
      pwned: true,
    });
  });
  it('weak_password sans pwned (ou sans raisons)', () => {
    expect(weakPasswordRefusal({ code: 'weak_password', reasons: ['length'] })).toEqual({
      pwned: false,
    });
    expect(weakPasswordRefusal({ code: 'weak_password' })).toEqual({ pwned: false });
  });
  it('temoin negatif : toute autre erreur, ou aucune, rend null', () => {
    expect(weakPasswordRefusal({ code: 'same_password', reasons: ['pwned'] })).toBeNull();
    expect(weakPasswordRefusal(null)).toBeNull();
    expect(weakPasswordRefusal(undefined)).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import {
  ACTIVE_PAYMENT_METHOD_IDS,
  ALL_PAYMENT_METHOD_IDS,
  DEFAULT_PAYMENT_METHODS,
  isValidPaymentReference,
  normalizePaymentReference,
  paymentReferenceLooksOff,
  requiresPaymentReference,
} from '../methods';

describe('moyens de paiement declares (D10)', () => {
  it('especes, carte et les cinq mobile money (Moov Money compris) sont proposes en caisse', () => {
    expect([...ACTIVE_PAYMENT_METHOD_IDS].sort()).toEqual(
      ['card', 'cash', 'free_money', 'moov_money', 'mtn_momo', 'orange_money', 'wave'].sort(),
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

describe('numero de reference de la transaction (ordre 2026-12-05)', () => {
  it('obligatoire pour le mobile money seulement (carte : decision du 2026-12-12)', () => {
    expect(requiresPaymentReference('cash')).toBe(false);
    expect(requiresPaymentReference('card')).toBe(false);
    for (const id of ALL_PAYMENT_METHOD_IDS.filter((m) => m !== 'cash' && m !== 'card')) {
      expect(requiresPaymentReference(id)).toBe(true);
    }
  });

  it('accepte 4 a 64 caracteres: lettres, chiffres et - _ / .', () => {
    expect(isValidPaymentReference('MP24')).toBe(true);
    expect(isValidPaymentReference('MP241205.1730/A-12_x')).toBe(true);
    expect(isValidPaymentReference('A'.repeat(64))).toBe(true);
    expect(isValidPaymentReference('  OM-2412  ')).toBe(true);
  });

  it('temoins negatifs: vide, trop court, trop long, espace interne, ponctuation', () => {
    expect(isValidPaymentReference('')).toBe(false);
    expect(isValidPaymentReference(undefined)).toBe(false);
    expect(isValidPaymentReference('ABC')).toBe(false);
    expect(isValidPaymentReference('A'.repeat(65))).toBe(false);
    expect(isValidPaymentReference('MP2412!')).toBe(false);
    expect(isValidPaymentReference('REF\u00e9123')).toBe(false);
  });

  it('normalise: espaces retires, majuscules', () => {
    expect(normalizePaymentReference('  mp-1  ')).toBe('MP-1');
    expect(normalizePaymentReference('t_ab cd')).toBe('T_ABCD');
    expect(normalizePaymentReference(null)).toBe('');
  });

  it('avertit sans bloquer quand le format du moyen differe', () => {
    expect(paymentReferenceLooksOff('orange_money', 'MP261205.1730.12345678')).toBe(false);
    expect(paymentReferenceLooksOff('orange_money', 'ci261123.1442.42124654')).toBe(false);
    expect(paymentReferenceLooksOff('moov_money', 'DCJ837MLLO')).toBe(false);
    expect(paymentReferenceLooksOff('wave', 't_et6vb7dtbqdh4jgw')).toBe(false);
    expect(paymentReferenceLooksOff('wave', '992021a14ff315722669')).toBe(true);
    expect(paymentReferenceLooksOff('moov_money', 'XX12345678')).toBe(true);
    expect(paymentReferenceLooksOff('orange_money', 'MP12')).toBe(true);
    expect(paymentReferenceLooksOff('card', 'abc123')).toBe(false);
    expect(paymentReferenceLooksOff('wave', '')).toBe(false);
    // jamais bloquant : un format inhabituel reste une reference valide
    expect(isValidPaymentReference('992021a14ff315722669')).toBe(true);
  });
});

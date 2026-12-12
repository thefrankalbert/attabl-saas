import { describe, it, expect } from 'vitest';
import {
  PAYMENT_REFERENCE_INVALID_MESSAGE,
  PAYMENT_REFERENCE_REQUIRED_MESSAGE,
  PAYMENT_REFERENCE_USED_MESSAGE,
  PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE,
  paymentReferenceErrorCode,
  paymentReferenceField,
  paymentReferenceFor,
  paymentReferenceIssue,
} from '../payment-reference.schema';

describe('reference de la transaction : regle moyen / reference (ordre 2026-12-05)', () => {
  it.each(['wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money'])(
    '%s sans reference : refuse avec un message clair',
    (method) => {
      expect(paymentReferenceIssue(method, undefined)).toBe(PAYMENT_REFERENCE_REQUIRED_MESSAGE);
      expect(paymentReferenceIssue(method, '   ')).toBe(PAYMENT_REFERENCE_REQUIRED_MESSAGE);
    },
  );

  it('format invalide : refuse', () => {
    expect(paymentReferenceIssue('wave', 'AB')).toBe(PAYMENT_REFERENCE_INVALID_MESSAGE);
    expect(paymentReferenceIssue('orange_money', 'MP0001!')).toBe(
      PAYMENT_REFERENCE_INVALID_MESSAGE,
    );
    // espaces internes retires : valide
    expect(paymentReferenceIssue('orange_money', 'mp 0001')).toBeNull();
  });

  it('temoin positif : reference valide, espaces autour toleres', () => {
    expect(paymentReferenceIssue('moov_money', '  MOOV.2412/05  ')).toBeNull();
  });

  it('especes : la reference est ignoree, jamais une erreur', () => {
    expect(paymentReferenceIssue('cash', undefined)).toBeNull();
    expect(paymentReferenceIssue('cash', 'n importe quoi !')).toBeNull();
  });

  it('carte : aucune reference demandee (decision du proprietaire du 2026-12-12)', () => {
    expect(paymentReferenceIssue('card', undefined)).toBeNull();
    expect(paymentReferenceIssue('card', 'n importe quoi !')).toBeNull();
    expect(paymentReferenceFor('card', 'TPE-0001')).toBeNull();
  });

  it('jamais de reference sans moyen', () => {
    expect(paymentReferenceIssue(undefined, 'MP-2412')).toBe(
      PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE,
    );
    expect(paymentReferenceIssue(undefined, undefined)).toBeNull();
  });

  it('reference transmise a la base : nettoyee, ou null hors mobile money', () => {
    expect(paymentReferenceFor('wave', '  MP-1  ')).toBe('MP-1');
    expect(paymentReferenceFor('cash', 'MP-1')).toBeNull();
    expect(paymentReferenceFor('card', '')).toBeNull();
  });

  it('champ brut : optionnel, borne a 200 caracteres', () => {
    expect(paymentReferenceField.safeParse(undefined).success).toBe(true);
    expect(paymentReferenceField.safeParse('A'.repeat(200)).success).toBe(true);
    expect(paymentReferenceField.safeParse('A'.repeat(201)).success).toBe(false);
  });
});

describe('code de refus de reference, traduit par la caisse', () => {
  it('chaque message de refus a son code', () => {
    expect(paymentReferenceErrorCode(PAYMENT_REFERENCE_REQUIRED_MESSAGE)).toBe('reference_missing');
    expect(paymentReferenceErrorCode(PAYMENT_REFERENCE_INVALID_MESSAGE)).toBe('reference_invalid');
    expect(paymentReferenceErrorCode(PAYMENT_REFERENCE_USED_MESSAGE)).toBe('reference_used');
  });

  it('un autre message ne donne aucun code', () => {
    expect(paymentReferenceErrorCode('Impossible d encaisser une commande annulee')).toBeNull();
  });
});

describe('orthographe des messages montres tels quels par la fiche commande', () => {
  // Banc d'encaissements 2026-12-12: la fiche commande affiche `res.error`
  // sans traduction; les messages sortaient sans accents ("numero", "deja").
  it.each([
    [PAYMENT_REFERENCE_REQUIRED_MESSAGE, 'numéro'],
    [PAYMENT_REFERENCE_INVALID_MESSAGE, 'Numéro'],
    [PAYMENT_REFERENCE_INVALID_MESSAGE, 'caractères'],
    [PAYMENT_REFERENCE_USED_MESSAGE, 'déjà'],
    [PAYMENT_REFERENCE_USED_MESSAGE, 'Vérifiez'],
    [PAYMENT_REFERENCE_USED_MESSAGE, 'téléphone'],
    [PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE, "d'abord"],
  ])('%s contient %s', (message, mot) => {
    expect(message).toContain(mot);
  });
});

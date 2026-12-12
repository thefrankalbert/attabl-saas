import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  normalizeTransactionRef,
  parseBalanceCents,
  parseOrangeMoneyReceipt,
} from '@/lib/billing/orange-money/parse-sms';
import { mobileMoneyBalanceSchema } from '@/lib/validations/sms-gateway.schema';
import { verifySmsGatewaySignature } from '@/lib/billing/orange-money/verify-sms-gateway-signature';

// Format d'un vrai SMS (capture du proprietaire, 2026-12-12), valeurs INVENTEES.
const REAL_SMS =
  "Cher client, vous avez recu 12500.0 FCFA, Frais:  FCFA, Taxe: FCFA de 70112233 NOM PRENOM. Votre solde est de 48210.50 FCFA. ID Trans: CI261201.0930.11223344. Merci d'utiliser Orange Money.";

describe('parseOrangeMoneyReceipt', () => {
  it('lit le montant, le numero de transaction et le payeur du vrai SMS', () => {
    expect(parseOrangeMoneyReceipt(REAL_SMS)).toMatchObject({
      amount: 12500,
      transactionRef: 'CI261201.0930.11223344',
      payerMsisdn: '70112233',
      balanceCents: 4821050,
    });
  });

  it('ne garde jamais le solde', () => {
    const r = parseOrangeMoneyReceipt(REAL_SMS);
    expect(r?.bodyRedacted).not.toContain('48210');
    expect(r?.bodyRedacted).toContain('[masque]');
  });

  it('masque aussi un solde annonce par une formule longue', () => {
    const r = parseOrangeMoneyReceipt(
      'Vous avez recu 39000 FCFA de 70112233. Votre nouveau solde Orange Money est de 123 456 FCFA. ID Trans: CI261201.0930.11223344',
    );
    expect(r?.balanceCents).toBe(12345600);
    expect(r?.bodyRedacted).not.toMatch(/123\s?456/);
  });

  it('accepte "reçu" accentue et un montant avec separateur de milliers', () => {
    const r = parseOrangeMoneyReceipt(
      'Vous avez reçu 39 000 FCFA de 70000000 X. ID Trans: CI261212.0900.11112222.',
    );
    expect(r).toMatchObject({ amount: 39000, transactionRef: 'CI261212.0900.11112222' });
  });

  it.each([
    ['un envoi', 'Vous avez envoye 39000.0 FCFA a 70000000. ID Trans: CI261212.0900.11112222.'],
    ['sans numero de transaction', 'Cher client, vous avez recu 39000.0 FCFA de 70000000.'],
    [
      'un montant a centimes',
      'vous avez recu 39000.50 FCFA de 7. ID Trans: CI261212.0900.11112222',
    ],
    ['une promotion', 'Orange Money: gagnez 39000 FCFA ! ID Trans: CI261212.0900.11112222'],
  ])('ignore %s', (_, text) => {
    expect(parseOrangeMoneyReceipt(text)).toBeNull();
  });
});

describe('lecture d un SMS anormal (pas de blocage)', () => {
  it('message geant ou fabrique : rendu vite, sans resultat', () => {
    const start = performance.now();
    expect(parseOrangeMoneyReceipt('vous avez recu ' + '1 '.repeat(5000) + 'x')).toBeNull();
    expect(
      parseOrangeMoneyReceipt('vous avez recu 1' + ' 1'.repeat(400) + ' x ID Trans: ABCDEF'),
    ).toBeNull();
    expect(normalizeTransactionRef('A' + '.'.repeat(50000))).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('normalizeTransactionRef', () => {
  it('rend la meme forme que le SMS, quoi que tape le restaurant', () => {
    expect(normalizeTransactionRef(' ci261201.0930.11223344. ')).toBe('CI261201.0930.11223344');
    expect(normalizeTransactionRef('CI 2612 11.2136')).toBe('CI261211.2136');
  });
  it('refuse ce qui ne ressemble pas a un numero', () => {
    expect(normalizeTransactionRef('abc')).toBeNull();
    expect(normalizeTransactionRef("'; drop table x;--")).toBeNull();
  });
});

describe('verifySmsGatewaySignature', () => {
  const secret = 'cle-de-test';
  const body = '{"event":"system:ping","deviceId":"tel-1"}';
  const ts = '1765540000';
  const sign = (b: string, t: string, s = secret) =>
    createHmac('sha256', s)
      .update(b + t)
      .digest('hex');
  const base = { secret, rawBody: body, timestamp: ts, nowSeconds: Number(ts) + 10 };

  it('accepte une signature valide', () => {
    expect(verifySmsGatewaySignature({ ...base, signature: sign(body, ts) })).toBe(true);
  });
  it('refuse un corps modifie', () => {
    expect(
      verifySmsGatewaySignature({ ...base, rawBody: body + ' ', signature: sign(body, ts) }),
    ).toBe(false);
  });
  it('refuse une autre cle', () => {
    expect(verifySmsGatewaySignature({ ...base, signature: sign(body, ts, 'autre') })).toBe(false);
  });
  it('refuse un horodatage trop ancien (rejeu)', () => {
    expect(
      verifySmsGatewaySignature({
        ...base,
        nowSeconds: Number(ts) + 301,
        signature: sign(body, ts),
      }),
    ).toBe(false);
  });
  it('refuse une signature ou un horodatage absents', () => {
    expect(verifySmsGatewaySignature({ ...base, signature: null })).toBe(false);
    expect(verifySmsGatewaySignature({ ...base, timestamp: null, signature: sign(body, ts) })).toBe(
      false,
    );
  });
});

describe('parseBalanceCents (saisie du solde reel)', () => {
  it('lit les ecritures courantes', () => {
    expect(parseBalanceCents('48 210,50')).toBe(4_821_050);
    expect(parseBalanceCents('48210.5')).toBe(4_821_050);
    expect(parseBalanceCents('48210')).toBe(4_821_000);
  });
  it('refuse ce qui n est pas un montant (temoin negatif)', () => {
    expect(parseBalanceCents('')).toBeNull();
    expect(parseBalanceCents('-100')).toBeNull();
    expect(parseBalanceCents('12abc')).toBeNull();
  });
});

describe('mobileMoneyBalanceSchema', () => {
  it('accepte un solde en centimes', () => {
    expect(mobileMoneyBalanceSchema.safeParse({ deviceId: 'tel-1', balanceCents: 0 }).success).toBe(
      true,
    );
  });
  it('refuse negatif, decimal ou telephone vide', () => {
    for (const bad of [
      { deviceId: 'tel-1', balanceCents: -1 },
      { deviceId: 'tel-1', balanceCents: 1.5 },
      { deviceId: '', balanceCents: 1 },
    ]) {
      expect(mobileMoneyBalanceSchema.safeParse(bad).success).toBe(false);
    }
  });
});

import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { cashTenderedField, cashTenderedFor } from '../cash-tendered.schema';
import { remainingDue, summarize } from '@/services/payment.calc';
import { toMinorUnits } from '@/lib/utils/money';
import type { PaymentOrderRow, PaymentTender } from '@/services/payment.types';

const body = z.object({ cashTendered: cashTenderedField });

describe('cashTenderedField: une valeur invalide est abandonnee, jamais un refus', () => {
  it('garde un entier positif', () => {
    expect(body.parse({ cashTendered: 10000 }).cashTendered).toBe(10000);
  });
  it.each([0, -1, 1.5, 2_000_000_000, 'abc', null])('abandonne %s sans echouer', (v) => {
    expect(body.safeParse({ cashTendered: v }).success).toBe(true);
    expect(body.parse({ cashTendered: v }).cashTendered).toBeUndefined();
  });
  it('accepte un corps sans le champ (entree hors ligne ancienne)', () => {
    expect(body.parse({}).cashTendered).toBeUndefined();
  });
  it('ne voyage que pour les especes', () => {
    expect(cashTenderedFor('cash', 10000)).toBe(10000);
    expect(cashTenderedFor('card', 10000)).toBeNull();
    expect(cashTenderedFor('wave', 10000)).toBeNull();
    expect(cashTenderedFor('cash', undefined)).toBeNull();
  });
  it('unites mineures: XOF sans decimales, EUR en centimes', () => {
    expect(toMinorUnits(10000, 'XOF')).toBe(10000);
    expect(toMinorUnits(12.5, 'EUR')).toBe(1250);
  });
});

describe('constat M5: un remboursement ne rouvre jamais une note soldee', () => {
  const order = (payment_status: string): PaymentOrderRow =>
    ({
      id: 'o1',
      total: 8500,
      tip_amount: 0,
      display_currency: 'XOF',
      payment_status,
    }) as PaymentOrderRow;
  const t = (amount: number, status: 'completed' | 'refunded'): PaymentTender => ({
    id: `${status}-${amount}`,
    amount,
    method: 'cash',
    status,
    reference: null,
    cashTendered: null,
    clientRequestId: null,
    createdBy: null,
    createdAt: '2026-12-12T10:00:00Z',
  });

  it('note payee remboursee en partie: reste payee, rien a encaisser', () => {
    const s = summarize(order('paid'), [t(8500, 'completed'), t(1000, 'refunded')]);
    expect(s.paymentStatus).toBe('paid');
    expect(s.net).toBe(7500);
    expect(remainingDue(s)).toBe(0);
  });
  it('remboursee en totalite: refunded', () => {
    const s = summarize(order('refunded'), [t(8500, 'completed'), t(8500, 'refunded')]);
    expect(s.paymentStatus).toBe('refunded');
  });
  it('temoin: note payee en partie sans remboursement, reste du - net (inchange)', () => {
    const s = summarize(order('partial'), [t(5000, 'completed')]);
    expect(s.paymentStatus).toBe('partial');
    expect(remainingDue(s)).toBe(3500);
  });
  it('temoin: note partielle remboursee, reste du - net (decision humaine, inchange)', () => {
    const s = summarize(order('partial'), [t(5500, 'completed'), t(1000, 'refunded')]);
    expect(s.paymentStatus).toBe('partial');
    expect(remainingDue(s)).toBe(4000);
  });
  // D1 : jamais soldee, un acompte rendu en entier laisse la note a encaisser.
  it.each([
    ['partial', null, 'served', 'pending', 8500],
    ['pending', null, 'served', 'pending', 8500],
    ['partial', '2026-12-24T10:00:00Z', 'served', 'refunded', null],
    ['refunded', null, 'cancelled', 'refunded', null],
    ['pending', null, 'cancelled', 'pending', null],
  ] as const)(
    'acompte rendu en entier (%s, payee le %s, %s) -> %s',
    (from, paidAt, status, to, left) => {
      const s = summarize({ ...order(from), paid_at: paidAt, status }, [
        t(1000, 'completed'),
        t(1000, 'refunded'),
      ]);
      expect(s.paymentStatus).toBe(to);
      if (left !== null) expect(remainingDue(s)).toBe(left);
    },
  );
});

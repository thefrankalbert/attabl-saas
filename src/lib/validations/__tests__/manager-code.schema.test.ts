import { describe, expect, it } from 'vitest';
import { managerCodeSchema, requestOverrideSchema } from '../manager-code.schema';

const TENANT = '11111111-1111-4111-a111-111111111111';
const ORDER = '22222222-2222-4222-a222-222222222222';
const COUPON = '33333333-3333-4333-a333-333333333333';
const APPROVER = '44444444-4444-4444-a444-444444444444';

describe('managerCodeSchema (F.1 : 6 chiffres)', () => {
  it('accepte 6 chiffres', () => {
    expect(managerCodeSchema.safeParse('482913').success).toBe(true);
  });
  it.each(['12345', '1234567', '12a456', ' 482913', ''])('refuse %j', (code) => {
    expect(managerCodeSchema.safeParse(code).success).toBe(false);
  });
});

describe('requestOverrideSchema', () => {
  const base = { tenantId: TENANT, approverId: APPROVER, code: '482913' };

  it('annuler : une commande, pas de coupon', () => {
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'cancel', orderId: ORDER }).success,
    ).toBe(true);
    expect(requestOverrideSchema.safeParse({ ...base, act: 'cancel' }).success).toBe(false);
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'cancel', orderId: ORDER, couponId: COUPON })
        .success,
    ).toBe(false);
  });

  it('remise : une commande OU un coupon, jamais les deux', () => {
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'discount', couponId: COUPON }).success,
    ).toBe(true);
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'discount', orderId: ORDER }).success,
    ).toBe(true);
    expect(
      requestOverrideSchema.safeParse({
        ...base,
        act: 'discount',
        orderId: ORDER,
        couponId: COUPON,
      }).success,
    ).toBe(false);
  });

  it('rembourser : un montant entier positif est exige', () => {
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'refund', orderId: ORDER, amount: 2500 })
        .success,
    ).toBe(true);
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'refund', orderId: ORDER }).success,
    ).toBe(false);
    expect(
      requestOverrideSchema.safeParse({ ...base, act: 'refund', orderId: ORDER, amount: 12.5 })
        .success,
    ).toBe(false);
  });

  it('un acte hors liste est refuse', () => {
    expect(requestOverrideSchema.safeParse({ ...base, act: 'pay', orderId: ORDER }).success).toBe(
      false,
    );
  });
});

import { describe, expect, it } from 'vitest';
import { manualActivationSchema } from '@/lib/validations/manual-subscription.schema';
import { proposeReceiptNumber } from '../receipt-number';

describe('proposeReceiptNumber', () => {
  it('porte la date du jour et six signes sans ambiguite', () => {
    expect(proposeReceiptNumber(new Date('2026-12-29T15:00:00Z'))).toMatch(
      /^ATTABL-20261229-[A-HJ-NP-Z2-9]{6}$/,
    );
  });

  it('change a chaque fois et passe la validation du formulaire telle quelle', () => {
    const numbers = Array.from({ length: 200 }, () => proposeReceiptNumber());
    expect(new Set(numbers).size).toBe(200);
    for (const n of numbers) {
      expect(manualActivationSchema.shape.reference.parse(n)).toBe(n);
    }
  });
});

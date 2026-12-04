import { describe, expect, it } from 'vitest';
import { isCronAuthorized } from '../cron-secret';

// S9 (audit securite 2026-12-04): comparaison du secret des crons.
describe('isCronAuthorized', () => {
  const secret = 'secret-de-test-assez-long';

  it('accepte l en-tete exact', () => {
    expect(isCronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
  });

  it.each([
    ['absent', null],
    ['vide', ''],
    ['sans prefixe', secret],
    ['secret tronque', `Bearer ${secret.slice(0, -1)}`],
    ['secret prolonge', `Bearer ${secret}x`],
    ['autre secret', 'Bearer autre'],
  ])('refuse un en-tete %s', (_cas, entete) => {
    expect(isCronAuthorized(entete, secret)).toBe(false);
  });
});

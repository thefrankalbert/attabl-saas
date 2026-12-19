import { describe, it, expect, afterEach, vi } from 'vitest';
import { isCardPaymentOpen } from '../card-payment';

describe('isCardPaymentOpen', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['production', 'sk_test_x', false],
    ['production', 'rk_test_x', false],
    ['production', '', false],
    ['production', 'sk_live_x', true],
    ['production', 'rk_live_x', true],
    ['preview', 'sk_test_x', true],
    ['', 'sk_test_x', true],
  ])('VERCEL_ENV=%s, cle=%s -> %s', (env, key, attendu) => {
    vi.stubEnv('VERCEL_ENV', env);
    vi.stubEnv('STRIPE_SECRET_KEY', key);
    expect(isCardPaymentOpen()).toBe(attendu);
  });
});

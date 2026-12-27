// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePosCoupon } from '../usePosCoupon';

vi.mock('next-intl', () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

async function errorFor(status: number, error: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ valid: false, error }), { status })),
  );
  const { result } = renderHook(() => usePosCoupon(1000));
  await act(() => result.current.validateCoupon('PROMO'));
  return result.current.couponError;
}

describe('usePosCoupon : message selon la reponse', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([500, 503])('%i : panne, pas "code invalide"', async (status) => {
    expect(await errorFor(status, 'Code promo invalide')).toBe('couponValidationError');
  });

  it.each([
    [400, 'Code promo invalide'],
    [404, 'Code promo invalide'],
    [429, 'Trop de requetes'],
  ])('%i : le message du serveur, inchange', async (status, message) => {
    expect(await errorFor(status, message)).toBe(message);
  });
});

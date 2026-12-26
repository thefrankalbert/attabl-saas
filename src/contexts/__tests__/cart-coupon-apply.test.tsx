// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CartProvider, useCart } from '../CartContext';

vi.mock('../TenantContext', () => ({
  useTenant: () => ({ tenantId: 't1', slug: 'resto', tenant: { currency: 'XOF' } }),
}));
vi.mock('@/lib/device-id', () => ({ getDeviceId: () => 'dev-1' }));

const wrapper = ({ children }: { children: ReactNode }) => <CartProvider>{children}</CartProvider>;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const apply = async (status: number, json: () => Promise<unknown>) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: status === 200, status, json })),
  );
  const { result } = renderHook(() => useCart(), { wrapper });
  let outcome: { success: boolean; errorKey?: string } | undefined;
  await act(async () => {
    outcome = await result.current.applyCoupon('promo');
  });
  return outcome;
};

describe('applyCoupon: reponse du serveur', () => {
  it('dit trop d essais sur un 429, meme avec un corps non JSON', async () => {
    const outcome = await apply(429, async () => {
      throw new SyntaxError('Unexpected token <');
    });
    expect(outcome).toEqual({ success: false, errorKey: 'promoTooMany' });
  });

  it('dit trop d essais sur un 429 avec un corps JSON', async () => {
    const outcome = await apply(429, async () => ({ valid: false }));
    expect(outcome).toEqual({ success: false, errorKey: 'promoTooMany' });
  });

  it('dit code invalide sur un refus 400', async () => {
    const outcome = await apply(400, async () => ({ valid: false }));
    expect(outcome).toEqual({ success: false, errorKey: 'promoInvalid' });
  });

  it('reussit sur un code valide', async () => {
    const outcome = await apply(200, async () => ({
      valid: true,
      couponId: 'c1',
      discountAmount: 100,
    }));
    expect(outcome).toEqual({ success: true });
  });
});

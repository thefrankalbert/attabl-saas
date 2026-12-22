// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CartProvider, useCart } from '../CartContext';

vi.mock('../TenantContext', () => ({
  useTenant: () => ({
    tenantId: 't1',
    slug: 'resto',
    tenant: { currency: 'XOF', enable_tax: false, enable_service_charge: false },
  }),
}));
vi.mock('@/lib/device-id', () => ({ getDeviceId: () => 'dev-1' }));

const wrapper = ({ children }: { children: ReactNode }) => <CartProvider>{children}</CartProvider>;
const line = { id: 'plat', name: 'Plat', price: 10000, quantity: 1 };

// Mimics the server: -10%, minimum order 5000.
const serverAnswer = (subtotal: number) =>
  subtotal < 5000
    ? { ok: false, body: { valid: false, error: 'min' } }
    : { ok: true, body: { valid: true, couponId: 'c1', discountAmount: subtotal * 0.1 } };

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
    const { subtotal } = JSON.parse(init.body);
    const a = serverAnswer(subtotal);
    return { ok: a.ok, status: a.ok ? 200 : 400, json: async () => a.body };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const withCoupon = async () => {
  const hook = renderHook(() => useCart(), { wrapper });
  act(() => hook.result.current.addToCart(line, 'r1', true));
  await act(async () => {
    await hook.result.current.applyCoupon('promo');
  });
  fetchMock.mockClear();
  return hook;
};

describe('PC-02: remise du panier revalidee', () => {
  it('recalcule la remise quand le sous-total augmente', async () => {
    const { result } = await withCoupon();
    expect(result.current.discountAmount).toBe(1000);
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.discountAmount).toBe(3000);
    expect(result.current.appliedCoupon?.discountAmount).toBe(3000);
  });

  it('retire le coupon quand le panier passe sous le minimum', async () => {
    const { result } = await withCoupon();
    act(() => result.current.removeFromCart('plat'));
    act(() => result.current.addToCart({ ...line, price: 3000 }, 'r1', true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.appliedCoupon).toBeNull();
    expect(result.current.discountAmount).toBe(0);
    expect(result.current.couponRevalidationError).toBe('promoInvalid');
  });

  it('ne rappelle pas le serveur quand le sous-total ne change pas', async () => {
    const { result } = await withCoupon();
    act(() => result.current.setNotes('sans piment'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.discountAmount).toBe(1000);
  });

  it('ignore une reponse perimee', async () => {
    const { result } = await withCoupon();
    let release: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    act(() => result.current.updateQuantity('plat', 2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    // The cart changes again while the first answer is still in flight.
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      release({
        ok: true,
        status: 200,
        json: async () => ({ valid: true, couponId: 'c1', discountAmount: 2000 }),
      });
      await vi.advanceTimersByTimeAsync(0);
    });
    // The stale answer (for 20000) must not be applied while the new check
    // waits, and no unconfirmed discount is shown meanwhile (M-1).
    expect(result.current.discountAmount).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.discountAmount).toBe(3000);
  });

  it('annule le minuteur au demontage', async () => {
    const { result, unmount } = await withCoupon();
    act(() => result.current.updateQuantity('plat', 2));
    unmount();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('debounce: aucun appel a 399 ms, un seul a 400 ms avec le dernier sous-total', async () => {
    const { result } = await withCoupon();
    act(() => result.current.updateQuantity('plat', 2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(399);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).subtotal).toBe(30000);
  });

  it.each([429, 500, 503])('garde le coupon sans message sur une reponse %i', async (status) => {
    const { result } = await withCoupon();
    fetchMock.mockImplementationOnce(async () => ({
      ok: false,
      status,
      json: async () => ({ valid: false, error: 'limite' }),
    }));
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.appliedCoupon?.code).toBe('PROMO');
    // M-1: the old cart's discount is never shown for the new cart.
    expect(result.current.discountAmount).toBe(0);
    expect(result.current.couponRevalidationError).toBeNull();
    // No verdict: a new try 15 s later, which confirms the discount.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.discountAmount).toBe(3000);
  });

  it('garde le coupon sans message sur une erreur reseau, sans remise non confirmee', async () => {
    const { result } = await withCoupon();
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.appliedCoupon?.code).toBe('PROMO');
    expect(result.current.discountAmount).toBe(0);
    expect(result.current.couponRevalidationError).toBeNull();
    // L-4: a new try after a network error too, which confirms the discount.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.discountAmount).toBe(3000);
  });

  it('ignore un refus perime (garde stale du verdict invalide)', async () => {
    const { result } = await withCoupon();
    let release: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    act(() => result.current.updateQuantity('plat', 2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      release({ ok: false, status: 400, json: async () => ({ valid: false }) });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.appliedCoupon?.code).toBe('PROMO');
    expect(result.current.couponRevalidationError).toBeNull();
  });

  it('panier vide: pas de revalidation, clearCart remet l erreur a zero', async () => {
    const { result } = await withCoupon();
    act(() => result.current.removeFromCart('plat'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    // Force an error state, then clear the cart.
    act(() => result.current.addToCart({ ...line, price: 3000 }, 'r1', true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.couponRevalidationError).toBe('promoInvalid');
    act(() => result.current.clearCart());
    expect(result.current.couponRevalidationError).toBeNull();
  });

  it('abandonne la requete apres 10 s sans reponse et garde le coupon', async () => {
    // AbortSignal.timeout pilote par les faux minuteurs, pour tenir le delai exact.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), ms);
      return controller.signal;
    });
    const { result } = await withCoupon();
    let aborted = false;
    fetchMock.mockImplementationOnce(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            aborted = true;
            reject(init.signal.reason);
          });
        }),
    );
    act(() => result.current.updateQuantity('plat', 3));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400 + 9999);
    });
    // Temoin : a 9,999 s la requete attend encore.
    expect(AbortSignal.timeout).toHaveBeenCalledWith(10000);
    expect(aborted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(aborted).toBe(true);
    expect(result.current.appliedCoupon?.code).toBe('PROMO');
    expect(result.current.discountAmount).toBe(0);
    expect(result.current.couponRevalidationError).toBeNull();
  });

  for (const verdict of ['valide', 'refuse'] as const) {
    it(`un ancien verdict (${verdict}) n ecrase pas un code applique entre-temps`, async () => {
      const { result } = await withCoupon();
      let releaseOld: (v: unknown) => void = () => {};
      let releaseNew: (v: unknown) => void = () => {};
      fetchMock
        .mockImplementationOnce(() => new Promise((r) => (releaseOld = r)))
        .mockImplementationOnce(() => new Promise((r) => (releaseNew = r)));
      act(() => result.current.updateQuantity('plat', 3));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      // Revalidation de PROMO en vol ; le client applique AUTRE.
      await act(async () => {
        const applying = result.current.applyCoupon('autre');
        releaseNew({
          ok: true,
          status: 200,
          json: async () => ({ valid: true, couponId: 'c2', discountAmount: 500 }),
        });
        await applying;
        releaseOld(
          verdict === 'valide'
            ? { ok: true, status: 200, json: async () => ({ valid: true, discountAmount: 3000 }) }
            : { ok: false, status: 400, json: async () => ({ valid: false }) },
        );
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.appliedCoupon?.code).toBe('AUTRE');
      expect(result.current.appliedCoupon?.discountAmount).toBe(500);
      expect(result.current.couponRevalidationError).toBeNull();
    });
  }

  it('espace les nouveaux essais pendant une panne longue (15 s puis 30 s)', async () => {
    const { result } = await withCoupon();
    fetchMock.mockImplementation(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ valid: false }),
    }));
    act(() => result.current.updateQuantity('plat', 3));
    const tick = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };
    await tick(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(15000);
    await tick(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The next try waits 30 s, not 15 s.
    await tick(15000);
    await tick(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick(15000);
    await tick(400);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.discountAmount).toBe(0);
  });

  describe('rythme des nouveaux essais (L-5, L-6, L-7)', () => {
    const outage = () =>
      fetchMock.mockImplementation(async () => ({
        ok: false,
        status: 503,
        json: async () => ({ valid: false }),
      }));
    const tick = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };
    // A retry timer, then the 400 ms debounce of the effect it re-runs: React
    // re-renders only when each act() ends, so the two run in separate acts.
    const retryAfter = async (ms: number) => {
      await tick(ms);
      await tick(400);
    };

    it('couponPending suit la confirmation du serveur pour le panier actuel', async () => {
      const { result } = await withCoupon();
      expect(result.current.couponPending).toBe(false);
      act(() => result.current.updateQuantity('plat', 3));
      expect(result.current.couponPending).toBe(true);
      await tick(400);
      expect(result.current.couponPending).toBe(false);
    });

    it('plafonne l attente a 120 s pendant une panne longue', async () => {
      const { result } = await withCoupon();
      outage();
      act(() => result.current.updateQuantity('plat', 3));
      // 400 ms, then 15 s, 30 s, 60 s, 120 s, 120 s (each followed by 400 ms).
      await tick(400);
      for (const wait of [15000, 30000, 60000, 120000]) await retryAfter(wait);
      expect(fetchMock).toHaveBeenCalledTimes(5);
      await retryAfter(120000);
      expect(fetchMock).toHaveBeenCalledTimes(6);
    });

    it('repart a 15 s apres une confirmation', async () => {
      const { result } = await withCoupon();
      outage();
      act(() => result.current.updateQuantity('plat', 3));
      await tick(400);
      for (const wait of [15000, 30000]) await retryAfter(wait);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      fetchMock.mockImplementationOnce(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ valid: true, couponId: 'c1', discountAmount: 3000 }),
      }));
      await retryAfter(60000);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(result.current.couponPending).toBe(false);
      // New cart change during the outage: the first new try waits 15 s again.
      act(() => result.current.updateQuantity('plat', 2));
      await tick(400);
      expect(fetchMock).toHaveBeenCalledTimes(5);
      await retryAfter(15000);
      expect(fetchMock).toHaveBeenCalledTimes(6);
    });

    it('repart a 15 s apres un refus puis un nouveau code', async () => {
      const { result } = await withCoupon();
      outage();
      act(() => result.current.updateQuantity('plat', 3));
      await tick(400);
      await retryAfter(15000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      fetchMock.mockImplementationOnce(async () => ({
        ok: false,
        status: 400,
        json: async () => ({ valid: false }),
      }));
      await retryAfter(30000);
      expect(result.current.appliedCoupon).toBeNull();
      // Code applied again, then the cart changes during a new outage.
      fetchMock.mockImplementationOnce(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ valid: true, couponId: 'c1', discountAmount: 3000 }),
      }));
      await act(async () => {
        await result.current.applyCoupon('promo');
      });
      const before = fetchMock.mock.calls.length;
      act(() => result.current.updateQuantity('plat', 2));
      await tick(400);
      await retryAfter(15000);
      expect(fetchMock.mock.calls.length - before).toBe(2);
    });
  });
});

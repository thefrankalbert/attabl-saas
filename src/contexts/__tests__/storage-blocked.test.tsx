// @vitest-environment happy-dom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../TenantContext', () => ({
  useTenant: () => ({ slug: 'resto', tenant: null, tenantId: 't-1' }),
}));

const blocked = () => {
  throw new DOMException('The operation is insecure.', 'SecurityError');
};

/** Les deux facons dont un navigateur refuse le stockage. */
const MODES = {
  "window.localStorage leve a l'acces": () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(blocked);
  },
  'chaque methode leve': () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
  },
};

const DISH = { id: 'plat-1', name: 'Plat', price: 500, quantity: 1 };

describe.each(Object.entries(MODES))('stockage refuse : %s', (_name, block) => {
  beforeEach(() => {
    vi.resetModules();
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}')),
    );
    block();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('le panier garde un plat, puis se vide sans erreur', async () => {
    const { CartProvider, useCart } = await import('../CartContext');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CartProvider>{children}</CartProvider>
    );
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart(DISH, 'resto-id');
    });
    expect(result.current.items).toHaveLength(1);
    // Appele juste apres une commande envoyee : une erreur ici ferait croire a
    // un echec, et le client commanderait deux fois.
    expect(() => act(() => result.current.clearCart())).not.toThrow();
    expect(result.current.items).toHaveLength(0);
  });

  it("la devise du restaurant s'affiche et peut changer", async () => {
    const { CurrencyProvider, useDisplayCurrency } = await import('../CurrencyContext');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CurrencyProvider tenantCurrency="XOF" supportedCurrencies={['XOF', 'EUR']}>
        {children}
      </CurrencyProvider>
    );
    const { result } = renderHook(() => useDisplayCurrency(), { wrapper });
    expect(result.current.displayCurrency).toBe('XOF');
    act(() => result.current.setDisplayCurrency('EUR'));
    expect(result.current.displayCurrency).toBe('EUR');
  });

  it('la table du QR et sa preuve restent lisibles pour la commande', async () => {
    const hook = await import('@/hooks/useScannedTable');
    hook.saveScannedTable('resto', 'T1', 'A'.repeat(22));
    expect(hook.readScannedTable('resto')).toBe('T1');
    expect(hook.readScannedTableToken('resto')).toBe('A'.repeat(22));
    hook.saveScannedTable('resto', 'T2');
    expect(hook.readScannedTable('resto')).toBe('T2');
    expect(hook.readScannedTableToken('resto')).toBeNull();
    hook.clearScannedTable('resto');
    expect(hook.readScannedTable('resto')).toBeNull();
  });
});

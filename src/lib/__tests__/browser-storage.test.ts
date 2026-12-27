// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserStorage } from '../browser-storage';

/** Stockage plein : lire et retirer marchent, ecrire leve. Rend le vrai stockage.
 * (Espionner Storage.prototype ne prend plus apres une premiere ecriture.) */
function fillStorage() {
  const real = window.localStorage;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => real.getItem(key),
    removeItem: (key: string) => real.removeItem(key),
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError');
    },
  });
  return real;
}

describe('browserStorage', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    browserStorage.removeItem('cle');
  });

  it('stockage normal : lit et ecrit dans le navigateur', () => {
    browserStorage.setItem('cle', 'a');
    expect(localStorage.getItem('cle')).toBe('a');
    localStorage.setItem('cle', 'b');
    expect(browserStorage.getItem('cle')).toBe('b');
    browserStorage.removeItem('cle');
    expect(localStorage.getItem('cle')).toBeNull();
  });

  it("stockage plein : la nouvelle valeur l'emporte sur l'ancienne, puis revient au navigateur", () => {
    browserStorage.setItem('cle', 'table-2');
    fillStorage();
    browserStorage.setItem('cle', 'table-1');
    expect(browserStorage.getItem('cle')).toBe('table-1');
    vi.unstubAllGlobals();
    browserStorage.setItem('cle', 'table-3');
    expect(localStorage.getItem('cle')).toBe('table-3');
    expect(browserStorage.getItem('cle')).toBe('table-3');
  });

  it("ecriture refusee : le dit, et garde par defaut l'ancienne valeur du navigateur", () => {
    expect(browserStorage.setItem('cle', 'ancienne')).toBe(true);
    const real = fillStorage();
    expect(browserStorage.setItem('cle', 'nouvelle')).toBe(false);
    expect(real.getItem('cle')).toBe('ancienne');
    expect(browserStorage.getItem('cle')).toBe('nouvelle');
  });

  it("ecriture refusee avec 'drop' : l'ancienne valeur est retiree du navigateur", () => {
    browserStorage.setItem('cle', 'table-9');
    const real = fillStorage();
    expect(browserStorage.setItem('cle', 'table-1', 'drop')).toBe(false);
    expect(real.getItem('cle')).toBeNull();
    expect(browserStorage.getItem('cle')).toBe('table-1');
  });

  it("stockage plein puis rechargement : l'ancienne table part, les anciennes commandes restent", async () => {
    const { saveScannedTable } = await import('@/hooks/useScannedTable');
    const { rememberOrderId } = await import('@/lib/offline/guest-outcome');
    saveScannedTable('resto', 'T9');
    rememberOrderId('resto', 'o-1');
    fillStorage();
    saveScannedTable('resto', 'T1');
    rememberOrderId('resto', 'o-2');
    // Rechargement : la copie en memoire est perdue, le navigateur garde le sien.
    vi.unstubAllGlobals();
    vi.resetModules();
    const table = await import('@/hooks/useScannedTable');
    const orders = await import('@/components/tenant/client-orders/types');
    expect(table.readScannedTable('resto')).toBeNull();
    expect(orders.getStoredOrderIds('resto')).toEqual(['o-1']);
  });
});

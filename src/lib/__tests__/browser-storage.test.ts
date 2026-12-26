// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserStorage } from '../browser-storage';

describe('browserStorage', () => {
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
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    browserStorage.setItem('cle', 'table-1');
    expect(browserStorage.getItem('cle')).toBe('table-1');
    full.mockRestore();
    browserStorage.setItem('cle', 'table-3');
    expect(localStorage.getItem('cle')).toBe('table-3');
    expect(browserStorage.getItem('cle')).toBe('table-3');
  });
});

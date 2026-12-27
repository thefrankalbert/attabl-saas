// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useScrollRestoration } from '../useScrollRestoration';

vi.mock('next/navigation', () => ({
  usePathname: () => '/menu',
  useSearchParams: () => new URLSearchParams('table=T1'),
}));

const KEY = 'scroll-pos:/menu?table=T1';
const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage')!;

const defiler = (y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
  window.dispatchEvent(new Event('scroll'));
};

describe('useScrollRestoration', () => {
  let erreurs: string[];
  // Une exception levee dans un ecouteur arrive ici, comme dans un navigateur.
  const noter = (e: ErrorEvent) => {
    erreurs.push(e.message);
    e.preventDefault();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    erreurs = [];
    window.addEventListener('error', noter);
    window.scrollTo = vi.fn((_x: number, y: number) => {
      Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
    }) as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    window.removeEventListener('error', noter);
    Object.defineProperty(window, 'sessionStorage', original);
    window.sessionStorage.clear();
  });

  const refuser = () =>
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('bloque', 'SecurityError');
      },
    });

  it('stockage permis : enregistre la position au defilement', () => {
    const { unmount } = renderHook(() => useScrollRestoration());
    defiler(420);
    expect(window.sessionStorage.getItem(KEY)).toBe('420');
    unmount();
  });

  it('stockage permis : restaure la position enregistree', () => {
    window.sessionStorage.setItem(KEY, '640');
    const { unmount } = renderHook(() => useScrollRestoration());
    vi.advanceTimersByTime(0);
    expect(window.scrollTo).toHaveBeenCalledWith(0, 640);
    unmount();
  });

  it('stockage refuse : la lecture ne leve pas et ne defile pas', () => {
    refuser();
    const { unmount } = renderHook(() => useScrollRestoration());
    expect(() => vi.advanceTimersByTime(0)).not.toThrow();
    expect(window.scrollTo).not.toHaveBeenCalled();
    unmount();
  });

  it('stockage refuse : defiler ne leve pas', () => {
    refuser();
    const { unmount } = renderHook(() => useScrollRestoration());
    defiler(420);
    expect(erreurs).toEqual([]);
    unmount();
  });
});

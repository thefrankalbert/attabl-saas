// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { RotatingWord } from '../RotatingWord';

const WORDS = ['restaurant', 'bistro', 'hotel'];

function etats(): string[] {
  return [...document.querySelectorAll('[data-etat]')].map(
    (n) => n.getAttribute('data-etat') ?? '',
  );
}

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal('IntersectionObserver', undefined); // happy-dom en fournit un qui ne notifie jamais
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced') && reduced,
  }));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('RotatingWord', () => {
  it('fait defiler les mots en boucle', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    render(<RotatingWord words={WORDS} />);
    expect(etats()).toEqual(['now', 'wait', 'out']);
    act(() => vi.advanceTimersByTime(2400));
    expect(etats()).toEqual(['out', 'now', 'wait']);
    act(() => vi.advanceTimersByTime(2400 * 2));
    expect(etats()).toEqual(['now', 'wait', 'out']);
  });

  it('s arrete apres un tour sur le premier mot', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    render(<RotatingWord words={WORDS} />);
    act(() => vi.advanceTimersByTime(2400 * 3));
    expect(etats()).toEqual(['now', 'wait', 'out']);
    act(() => vi.advanceTimersByTime(2400 * 2));
    expect(etats()).toEqual(['now', 'wait', 'out']);
    expect(document.querySelector('[data-etat="now"]')?.textContent).toBe('restaurant');
  });

  it('reste sur le premier mot si le mouvement est reduit', () => {
    vi.useFakeTimers();
    stubReducedMotion(true);
    render(<RotatingWord words={WORDS} />);
    act(() => vi.advanceTimersByTime(10000));
    expect(etats()).toEqual(['now', 'wait', 'out']);
  });

  it('ne demarre que quand le mot entre a l ecran', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    let notify: (e: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof notify) {
          notify = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<RotatingWord words={WORDS} />);
    act(() => vi.advanceTimersByTime(5000));
    expect(etats()).toEqual(['now', 'wait', 'out']);
    act(() => notify([{ isIntersecting: true }]));
    act(() => vi.advanceTimersByTime(2400));
    expect(etats()).toEqual(['out', 'now', 'wait']);
  });

  it('expose seulement le premier mot aux lecteurs d ecran', () => {
    stubReducedMotion(false);
    const { container } = render(<RotatingWord words={WORDS} />);
    expect(container.querySelector('.sr-only')?.textContent).toBe('restaurant');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });
});

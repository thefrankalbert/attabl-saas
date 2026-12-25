// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { RotatingWord, RotationProvider, RotationToggle } from '../RotatingWord';

const WORDS = ['restaurant', 'bistro', 'hotel'];
const env = { inView: true, reduced: false };

vi.mock('framer-motion', async () => {
  const React = await import('react');
  return {
    useInView: () => env.inView,
    useReducedMotion: () => env.reduced,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    motion: {
      span: (props: { 'data-texte': string }) =>
        React.createElement('span', { 'data-mot-actif': true, 'data-texte': props['data-texte'] }),
    },
  };
});

const actif = () => document.querySelector('[data-mot-actif]')?.getAttribute('data-texte');
const tick = (n = 1) => act(() => vi.advanceTimersByTime(2400 * n));

function monter() {
  vi.useFakeTimers();
  return render(
    <RotationProvider>
      <RotatingWord words={WORDS} />
      <RotationToggle pause="Pause" play="Lecture" />
    </RotationProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  env.inView = true;
  env.reduced = false;
});

describe('RotatingWord', () => {
  it('tourne en boucle et s arrete avec le bouton pause', () => {
    const { getByRole } = monter();
    tick();
    expect(actif()).toBe('bistro');
    tick(3);
    expect(actif()).toBe('bistro');
    fireEvent.click(getByRole('button', { name: 'Pause' }));
    tick(4);
    expect(actif()).toBe('bistro');
    fireEvent.click(getByRole('button', { name: 'Lecture' }));
    tick();
    expect(actif()).toBe('hotel');
  });

  it('reste fixe si le mouvement est reduit ou hors ecran', () => {
    env.reduced = true;
    monter();
    tick(3);
    expect(actif()).toBe('restaurant');
    cleanup();
    env.reduced = false;
    env.inView = false;
    monter();
    tick(3);
    expect(actif()).toBe('restaurant');
  });

  it('reserve la place de tous les mots et n en lit qu un', () => {
    const { container } = monter();
    expect(container.querySelectorAll('.invisible')).toHaveLength(3);
    expect(container.querySelector('.sr-only')?.textContent).toBe('restaurant');
    // Un seul mot dans le texte du titre: les autres sont dessines en CSS.
    expect(container.querySelector('h2, span')?.textContent).toBe('restaurant');
  });
});

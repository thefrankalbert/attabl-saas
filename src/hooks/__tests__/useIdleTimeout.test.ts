// @vitest-environment happy-dom
/**
 * Verrouillage de l'ecran (constat C1 du 23/12/2026) : le minuteur s'arretait
 * au premier verrouillage, la caisse ne se verrouillait plus ensuite.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useIdleTimeout } from '../useIdleTimeout';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('useIdleTimeout', () => {
  it('verrouille apres le delai d inactivite', () => {
    const onLock = vi.fn();
    renderHook(() => useIdleTimeout({ timeoutMinutes: 1, onLock }));
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(onLock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('se rearme apres le deverrouillage', () => {
    const onLock = vi.fn();
    const { rerender } = renderHook(
      ({ paused }) => useIdleTimeout({ timeoutMinutes: 1, onLock, paused }),
      { initialProps: { paused: false } },
    );
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);

    // Ecran verrouille : rien ne se passe, meme longtemps.
    rerender({ paused: true });
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);

    // Deverrouille : le delai repart de zero, puis le verrou revient.
    rerender({ paused: false });
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onLock).toHaveBeenCalledTimes(2);
  });

  it('un autre onglet actif repousse le verrou', () => {
    const onLock = vi.fn();
    renderHook(() => useIdleTimeout({ timeoutMinutes: 1, onLock }));
    act(() => {
      vi.advanceTimersByTime(50_000);
    });
    // Activite dans un autre onglet du meme appareil.
    localStorage.setItem('attabl-derniere-activite', String(Date.now()));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(onLock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('une activite datee dans le futur ne bloque pas le verrou', () => {
    const onLock = vi.fn();
    localStorage.setItem('attabl-derniere-activite', String(Date.now() + 3_600_000));
    renderHook(() => useIdleTimeout({ timeoutMinutes: 1, onLock }));
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('verrou impossible (hors ligne) : attend, puis verrouille des que possible', () => {
    const onLock = vi.fn();
    let possible = false;
    renderHook(() => useIdleTimeout({ timeoutMinutes: 1, onLock, canLock: () => possible }));
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(onLock).not.toHaveBeenCalled();
    possible = true;
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('temoin : sans delai configure, aucun verrou', () => {
    const onLock = vi.fn();
    renderHook(() => useIdleTimeout({ timeoutMinutes: null, onLock }));
    act(() => {
      vi.advanceTimersByTime(60 * 60_000);
    });
    expect(onLock).not.toHaveBeenCalled();
  });
});

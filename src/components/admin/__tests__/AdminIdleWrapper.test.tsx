// @vitest-environment happy-dom
/**
 * Verrouillage de l'ecran (constat A3 du 23/12/2026) : recharger la page ou
 * ouvrir un nouvel onglet ne doit pas retirer le verrou.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lock = vi.fn();
vi.mock('next/dynamic', () => ({
  default: () => (props: { isLocked: boolean }) => {
    lock(props.isLocked);
    return null;
  },
}));

// Le module garde une copie du verrou en memoire : un module neuf par test.
let AdminIdleWrapper: typeof import('../AdminIdleWrapper').AdminIdleWrapper;
beforeEach(async () => {
  vi.resetModules();
  ({ AdminIdleWrapper } = await import('../AdminIdleWrapper'));
});

const CLE = 'attabl-ecran-verrouille';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  lock.mockClear();
});

function rendre(idleTimeoutMinutes: number | null) {
  return render(
    <AdminIdleWrapper
      idleTimeoutMinutes={idleTimeoutMinutes}
      screenLockMode="password"
      tenantName="Test"
    >
      <p>contenu</p>
    </AdminIdleWrapper>,
  );
}

describe('AdminIdleWrapper', () => {
  it('reste verrouille apres un rechargement (verrou stocke)', () => {
    localStorage.setItem(CLE, '1');
    rendre(5);
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('temoin : rien de stocke, ecran ouvert', () => {
    rendre(5);
    expect(lock).toHaveBeenLastCalledWith(false);
  });

  it('suit un verrou pose depuis un autre onglet', () => {
    rendre(5);
    act(() => {
      localStorage.setItem(CLE, '1');
      window.dispatchEvent(new StorageEvent('storage', { key: CLE, newValue: '1' }));
    });
    expect(lock).toHaveBeenLastCalledWith(true);
  });

  it('stockage refuse par le navigateur : le verrou tient en memoire', () => {
    const refuse = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    vi.stubGlobal('localStorage', refuse);
    vi.useFakeTimers();
    rendre(1);
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(lock).toHaveBeenLastCalledWith(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('temoin : verrouillage desactive par le restaurant, un ancien verrou stocke est ignore', () => {
    localStorage.setItem(CLE, '1');
    rendre(null);
    expect(lock).toHaveBeenLastCalledWith(false);
  });
});

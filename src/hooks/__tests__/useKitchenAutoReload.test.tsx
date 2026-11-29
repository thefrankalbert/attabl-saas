// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup, act } from '@testing-library/react';

const mockUpdateAvailable = vi.fn<(v: string | undefined) => boolean>();
vi.mock('@/hooks/useUpdateAvailable', () => ({
  useUpdateAvailable: (v: string | undefined) => mockUpdateAvailable(v),
}));

const mockCountDrainable = vi.fn<(identity?: unknown) => Promise<number>>();
vi.mock('@/lib/offline/outbox-idb', () => ({
  getOrderOutbox: () => ({ countDrainable: mockCountDrainable }),
}));
vi.mock('@/lib/offline/outbox-identity', () => ({ getOutboxIdentity: () => null }));

import { KDS_SOUND_UNLOCKED_KEY, useKitchenAutoReload } from '../useKitchenAutoReload';
import { KDS_UPDATE_MESSAGE } from '@/lib/offline/sw-kitchen-reload';

const reload = vi.fn();

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

// Faux `navigator.serviceWorker` : on y envoie le message du worker a la main.
const workerListeners = new Set<(event: MessageEvent) => void>();
const fakeWorkerContainer = {
  addEventListener: (_type: string, cb: (event: MessageEvent) => void) => workerListeners.add(cb),
  removeEventListener: (_type: string, cb: (event: MessageEvent) => void) =>
    workerListeners.delete(cb),
};
function workerSays(type: string) {
  const ack = vi.fn();
  const event = { data: { type }, ports: [{ postMessage: ack }] } as unknown as MessageEvent;
  act(() => {
    for (const cb of workerListeners) cb(event);
  });
  return ack;
}

beforeEach(() => {
  vi.clearAllMocks();
  workerListeners.clear();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: fakeWorkerContainer,
  });
  mockUpdateAvailable.mockReturnValue(true);
  mockCountDrainable.mockResolvedValue(0);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, reload },
  });
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useKitchenAutoReload', () => {
  it('nouvelle version, ecran au repos, file vide: recharge', async () => {
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('aucune nouvelle version: ne recharge pas (temoin)', async () => {
    mockUpdateAvailable.mockReturnValue(false);
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('un geste est en cours: ne recharge pas', async () => {
    renderHook(() => useKitchenAutoReload('v1', () => true));
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('un geste en cours puis termine: recharge une fois libre', async () => {
    let busy = true;
    const isBusy = () => busy;
    vi.useFakeTimers();
    renderHook(() => useKitchenAutoReload('v1', isBusy));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(reload).not.toHaveBeenCalled();
    busy = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('la file hors ligne n est pas vide: ne recharge pas', async () => {
    mockCountDrainable.mockResolvedValue(2);
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(mockCountDrainable).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('jamais deux fois en moins de 5 minutes', async () => {
    sessionStorage.setItem('kds-auto-reload-at', String(Date.now() - 60_000));
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('dernier rechargement il y a plus de 5 minutes: recharge (temoin)', async () => {
    sessionStorage.setItem('kds-auto-reload-at', String(Date.now() - 6 * 60_000));
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // M2 : le navigateur ne joue un son qu'apres un geste sur le document COURANT.
  it('avant de recharger, la marque "son deverrouille" est effacee (l ecran redemandera le geste)', async () => {
    sessionStorage.setItem(KDS_SOUND_UNLOCKED_KEY, 'true');
    renderHook(() => useKitchenAutoReload('v1', () => false));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(KDS_SOUND_UNLOCKED_KEY)).toBeNull();
  });

  it('temoin : sans rechargement (geste en cours), la marque du son reste', async () => {
    sessionStorage.setItem(KDS_SOUND_UNLOCKED_KEY, 'true');
    renderHook(() => useKitchenAutoReload('v1', () => true));
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KDS_SOUND_UNLOCKED_KEY)).toBe('true');
  });

  describe('message du service worker (F1 : une seule regle de rechargement)', () => {
    const served = (version: string | null) =>
      vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () =>
          version === null
            ? (Promise.reject(new Error('hors ligne')) as never)
            : ({ ok: true, json: async () => ({ version }) } as Response),
        );
    beforeEach(() => mockUpdateAvailable.mockReturnValue(false));

    it('page d une AUTRE version que celle servie : acquitte (le worker ne recharge pas lui-meme) puis se recharge', async () => {
      served('v2');
      renderHook(() => useKitchenAutoReload('v1', () => false));
      await settle();
      expect(reload).not.toHaveBeenCalled();
      const ack = workerSays(KDS_UPDATE_MESSAGE);
      expect(ack).toHaveBeenCalledWith('ack');
      await settle();
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('page DEJA a jour (elle vient de se recharger sur la nouvelle version) : acquitte, AUCUN second rechargement, le son reste deverrouille', async () => {
      served('v2');
      sessionStorage.setItem(KDS_SOUND_UNLOCKED_KEY, 'true');
      renderHook(() => useKitchenAutoReload('v2', () => false));
      const ack = workerSays(KDS_UPDATE_MESSAGE);
      expect(ack).toHaveBeenCalledWith('ack');
      await settle();
      expect(reload).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(KDS_SOUND_UNLOCKED_KEY)).toBe('true');
    });

    it('version servie illisible (serveur injoignable) ou page sans version : acquitte, pas de rechargement', async () => {
      served(null);
      renderHook(() => useKitchenAutoReload('v1', () => false));
      expect(workerSays(KDS_UPDATE_MESSAGE)).toHaveBeenCalledWith('ack');
      await settle();
      expect(reload).not.toHaveBeenCalled();
      cleanup();
      served('v2');
      renderHook(() => useKitchenAutoReload(undefined, () => false));
      expect(workerSays(KDS_UPDATE_MESSAGE)).toHaveBeenCalledWith('ack');
      await settle();
      expect(reload).not.toHaveBeenCalled();
    });

    it('le message arrive pendant un geste : acquitte, mais PAS de rechargement par-dessus le geste', async () => {
      served('v2');
      renderHook(() => useKitchenAutoReload('v1', () => true));
      const ack = workerSays(KDS_UPDATE_MESSAGE);
      expect(ack).toHaveBeenCalledWith('ack');
      await settle();
      expect(reload).not.toHaveBeenCalled();
    });

    it('le message arrive avec une file hors ligne non vide : pas de rechargement', async () => {
      served('v2');
      mockCountDrainable.mockResolvedValue(1);
      renderHook(() => useKitchenAutoReload('v1', () => false));
      workerSays(KDS_UPDATE_MESSAGE);
      await settle();
      expect(reload).not.toHaveBeenCalled();
    });

    it('temoin : un autre message du worker n est ni acquitte ni suivi d un rechargement', async () => {
      served('v2');
      renderHook(() => useKitchenAutoReload('v1', () => false));
      const ack = workerSays('AUTRE_MESSAGE');
      await settle();
      expect(ack).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
    });
  });
});

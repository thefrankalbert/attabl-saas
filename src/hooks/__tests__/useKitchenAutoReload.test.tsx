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

import { useKitchenAutoReload } from '../useKitchenAutoReload';

const reload = vi.fn();

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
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
});

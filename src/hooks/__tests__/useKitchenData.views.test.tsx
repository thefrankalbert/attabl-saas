// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup, waitFor, act } from '@testing-library/react';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock('@/hooks/useSessionState', () => ({
  useSessionState: <T,>(_key: string, initial: T) => [initial, vi.fn()],
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/contexts/SoundContext', () => ({
  useSound: () => ({
    soundEnabled: false,
    toggleSound: vi.fn(),
    play: vi.fn(),
    audioRef: { current: null },
  }),
}));
vi.mock('@/hooks/mutations/useUpdateOrderStatus', () => ({
  useUpdateOrderStatus: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/hooks/useFullscreen', () => ({
  useFullscreen: () => ({ isFullscreen: false, toggleFullscreen: vi.fn() }),
}));
vi.mock('@/lib/offline/submit-order', () => ({ submitOrder: vi.fn() }));

// Faux client: chaque lecture est enregistree avec sa table et ses filtres `in`.
const reads: Array<{ table: string; statuses?: unknown[]; since?: string }> = [];
// Reponse de `get_restaurant_day_start` (journee de service lue en base).
const dayStart = { data: '2026-11-28T05:00:00+00:00' as string | null, calls: 0 };
type BroadcastHandler = (message: { payload?: Record<string, unknown> }) => void;
let handler: BroadcastHandler | undefined;
const channel = {
  on: vi.fn((_t: string, _f: unknown, cb: BroadcastHandler) => {
    handler = cb;
    return channel;
  }),
  subscribe: vi.fn(() => channel),
  unsubscribe: vi.fn(),
};
const mockChannel = vi.fn<(topic: string, opts: unknown) => typeof channel>(() => channel);
const supabase = {
  from(table: string) {
    const read: { table: string; statuses?: unknown[]; since?: string } = { table };
    reads.push(read);
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order']) b[m] = () => b;
    b.gte = (_col: string, value: string) => {
      read.since = value;
      return b;
    };
    b.in = (col: string, vals: unknown[]) => {
      if (col === 'status') read.statuses = vals;
      return b;
    };
    b.then = (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
    return b;
  },
  rpc: vi.fn(async (name: string) => {
    if (name === 'get_restaurant_day_start') dayStart.calls += 1;
    return { data: dayStart.data, error: null };
  }),
  realtime: { setAuth: vi.fn().mockResolvedValue(undefined) },
  channel: mockChannel,
  removeChannel: vi.fn(),
};
vi.mock('@/lib/supabase/client', () => ({ createClient: () => supabase }));

import { useKitchenData } from '../useKitchenData';

const activeLoads = () =>
  reads.filter((r) => r.table === 'kitchen_orders' && r.statuses?.includes('pending')).length;

beforeEach(() => {
  reads.length = 0;
  handler = undefined;
  dayStart.data = '2026-11-28T05:00:00+00:00';
  dayStart.calls = 0;
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe('useKitchenData: vues de cuisine et canal prive', () => {
  it('ne lit jamais la table orders, seulement les vues', async () => {
    const { result } = renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    const tables = new Set(reads.map((r) => r.table));
    expect(tables.has('kitchen_orders')).toBe(true);
    expect(tables.has('orders')).toBe(false);
    expect(tables.has('order_items')).toBe(false);
  });

  it('declare le canal PRIVE kitchen:<restaurant>', async () => {
    renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(mockChannel).toHaveBeenCalled());
    expect(mockChannel).toHaveBeenCalledWith('kitchen:t1', { config: { private: true } });
  });

  it('sans restaurant: aucun canal (temoin)', async () => {
    renderHook(() => useKitchenData({ tenantId: '' }));
    await new Promise((r) => setTimeout(r, 25));
    expect(mockChannel).not.toHaveBeenCalled();
  });

  it('une rafale de messages = UN seul rechargement, 300 ms apres le dernier', async () => {
    const { result } = renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(handler).toBeDefined());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    const before = activeLoads();
    act(() => {
      handler?.({});
      handler?.({});
      handler?.({});
    });
    expect(activeLoads()).toBe(before);
    await waitFor(() => expect(activeLoads()).toBe(before + 1), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 400));
    expect(activeLoads()).toBe(before + 1);
  });

  it('isBusy est faux au repos', async () => {
    const { result } = renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    expect(result.current.isBusy()).toBe(false);
  });

  // Bornes de date : jamais minuit de la tablette (un ticket de 23:50
  // disparaissait a 00:00 dans un bar ouvert la nuit).
  const sinceOf = (status: string) =>
    reads.find((r) => r.table === 'kitchen_orders' && r.statuses?.includes(status))?.since ?? '';

  it('tickets ACTIFS : 24 heures glissantes, pas une heure fixe', async () => {
    const { result } = renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    const age = Date.now() - new Date(sinceOf('pending')).getTime();
    expect(age).toBeGreaterThan(24 * 60 * 60 * 1000 - 60_000);
    expect(age).toBeLessThan(24 * 60 * 60 * 1000 + 60_000);
  });

  it('liste "terminees" : bornee par la journee de SERVICE lue en base', async () => {
    renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(sinceOf('delivered')).toBe('2026-11-28T05:00:00.000Z'));
    expect(supabase.rpc).toHaveBeenCalledWith('get_restaurant_day_start', { p_tenant_id: 't1' });
  });

  it('temoin : si la base ne rend pas la journee, les terminees retombent sur 24 heures glissantes', async () => {
    dayStart.data = null;
    renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(sinceOf('delivered')).not.toBe(''));
    const age = Date.now() - new Date(sinceOf('delivered')).getTime();
    expect(age).toBeGreaterThan(24 * 60 * 60 * 1000 - 60_000);
    expect(age).toBeLessThan(24 * 60 * 60 * 1000 + 60_000);
  });

  it('la journee n est pas relue a chaque rechargement des tickets', async () => {
    const { result } = renderHook(() => useKitchenData({ tenantId: 't1' }));
    await waitFor(() => expect(handler).toBeDefined());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    const before = activeLoads();
    act(() => handler?.({}));
    await waitFor(() => expect(activeLoads()).toBe(before + 1), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(dayStart.calls).toBe(1);
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const state = vi.hoisted(() => ({
  options: {} as { table: string; filter: string; onChange: () => void; onReconnect: () => void },
  open: [] as { table_number: string }[],
  reads: 0,
}));

vi.mock('@/hooks/useRealtimeSubscription', () => ({
  useRealtimeSubscription: (options: typeof state.options) => {
    state.options = options;
  },
}));
vi.mock('@/lib/pos/release-stale-tables', () => ({
  releaseStaleTablesThrottled: async () => undefined,
}));
vi.mock('@/lib/supabase/client', () => {
  const chain = {
    from: () => chain,
    select: () => chain,
    eq: () => chain,
    then: (resolve: (r: { data: { table_number: string }[] }) => void) => {
      state.reads += 1;
      resolve({ data: state.open });
    },
  };
  return { createClient: () => chain };
});

import { usePosOccupancy } from '../usePosOccupancy';

const flush = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('usePosOccupancy', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.open = [{ table_number: '4' }];
    state.reads = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('listens to orders: table_sessions is not published in realtime', () => {
    renderHook(() => usePosOccupancy('t1'));
    expect(state.options.table).toBe('orders');
    expect(state.options.filter).toBe('tenant_id=eq.t1');
  });

  it('a burst of order changes gives one read, after the session is closed', async () => {
    const { result } = renderHook(() => usePosOccupancy('t1'));
    await flush(0);
    expect([...result.current.occupiedTableNumbers]).toEqual(['4']);
    const before = state.reads;

    act(() => state.options.onChange());
    act(() => state.options.onChange());
    state.open = [];
    await flush(1000);

    expect(state.reads).toBe(before + 1);
    expect(result.current.occupiedTableNumbers.size).toBe(0);
  });

  it('reads again when the channel is back, and nothing after unmount', async () => {
    const { result, unmount } = renderHook(() => usePosOccupancy('t1'));
    await flush(0);
    state.open = [{ table_number: '4' }, { table_number: '7' }];
    await act(async () => state.options.onReconnect());
    await flush(0);
    expect(result.current.occupiedTableNumbers.has('7')).toBe(true);

    const before = state.reads;
    act(() => state.options.onChange());
    unmount();
    await flush(1000);
    expect(state.reads).toBe(before);
  });
});

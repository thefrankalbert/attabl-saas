// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

type StatusCallback = (status: string) => void;
const joins = vi.hoisted(() => [] as StatusCallback[]);

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    realtime: { setAuth: () => Promise.resolve() },
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb: StatusCallback) => {
          joins.push(cb);
          return ch;
        },
        unsubscribe: vi.fn(),
      };
      return ch;
    },
    removeChannel: vi.fn(),
  }),
}));

import { useRealtimeSubscription } from '../useRealtimeSubscription';

const flush = () => act(async () => {});
const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const status = (s: string, channel = joins.length - 1) => act(() => joins[channel](s));

async function mount(onReconnect?: () => void) {
  const hook = renderHook(
    ({ filter }) =>
      useRealtimeSubscription({ channelName: 'c', table: 'orders', filter, onReconnect }),
    { initialProps: { filter: 'tenant_id=eq.a' } },
  );
  await flush();
  return hook;
}

describe('useRealtimeSubscription onReconnect', () => {
  beforeEach(() => {
    joins.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing on the first join', async () => {
    const onReconnect = vi.fn();
    await mount(onReconnect);
    status('SUBSCRIBED');
    await tick(3000);
    expect(onReconnect).not.toHaveBeenCalled();
  });

  it('calls once when the channel is back after a failure, rebuild included', async () => {
    const onReconnect = vi.fn();
    await mount(onReconnect);
    status('CHANNEL_ERROR');
    await tick(2000); // rebuild
    expect(joins).toHaveLength(2);
    status('SUBSCRIBED');
    await tick(1000);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps a channel that came back on its own before the planned rebuild', async () => {
    const onReconnect = vi.fn();
    await mount(onReconnect);
    status('SUBSCRIBED');
    status('CHANNEL_ERROR');
    await tick(1000);
    status('SUBSCRIBED');
    await tick(5000);
    expect(joins).toHaveLength(1);
    expect(onReconnect).toHaveBeenCalledTimes(1);
    // A later failure still plans a rebuild.
    status('CHANNEL_ERROR');
    await tick(2000);
    expect(joins).toHaveLength(2);
  });

  it('gives a single call for online followed by a re-join', async () => {
    const onReconnect = vi.fn();
    await mount(onReconnect);
    status('SUBSCRIBED');
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    status('SUBSCRIBED');
    await tick(100);
    status('SUBSCRIBED');
    await tick(1000);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('calls on a re-join by supabase-js, and ignores CLOSED', async () => {
    const onReconnect = vi.fn();
    await mount(onReconnect);
    status('SUBSCRIBED');
    status('CLOSED');
    await tick(1000);
    expect(onReconnect).not.toHaveBeenCalled();
    status('SUBSCRIBED');
    await tick(1000);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('forgets the gap when the channel changes, and after unmount', async () => {
    const onReconnect = vi.fn();
    const hook = await mount(onReconnect);
    status('CHANNEL_ERROR');
    hook.rerender({ filter: 'tenant_id=eq.b' });
    await flush();
    status('SUBSCRIBED');
    await tick(3000);
    expect(onReconnect).not.toHaveBeenCalled();

    status('SUBSCRIBED'); // re-join: a call is pending
    hook.unmount();
    await tick(3000);
    expect(onReconnect).not.toHaveBeenCalled();
  });

  it('without onReconnect nothing breaks', async () => {
    await mount();
    status('CHANNEL_ERROR');
    await tick(2000);
    status('SUBSCRIBED');
    await tick(1000);
    expect(joins).toHaveLength(2);
  });
});

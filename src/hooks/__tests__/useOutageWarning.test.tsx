// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { logger } from '@/lib/logger';
import { useRealtimeSubscription } from '../useRealtimeSubscription';
import { usePrivateBroadcast } from '../usePrivateBroadcast';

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

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const status = (s: string) => act(() => joins[joins.length - 1](s));

describe.each([
  ['useRealtimeSubscription', () => useRealtimeSubscription({ channelName: 'c', table: 'orders' })],
  [
    'usePrivateBroadcast',
    () => usePrivateBroadcast({ topic: 't', event: 'e', onMessage: () => undefined }),
  ],
])('%s: outage warning', (_name, useChannel) => {
  beforeEach(() => {
    joins.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const mount = async () => {
    const hook = renderHook(useChannel);
    await tick(0);
    return hook;
  };

  it('stays silent for a 5 s cut', async () => {
    await mount();
    status('CHANNEL_ERROR');
    await tick(5000); // shorter than the private rebuild delay
    status('SUBSCRIBED');
    await tick(120_000);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('warns once for a long cut, and once more for the next one', async () => {
    await mount();
    status('CHANNEL_ERROR');
    for (let elapsed = 0; elapsed < 61_000; elapsed += 1000) {
      await tick(1000);
      if (elapsed % 15_000 === 0) status('TIMED_OUT');
    }
    expect(logger.warn).toHaveBeenCalledTimes(1);
    status('CHANNEL_ERROR');
    await tick(120_000);
    expect(logger.warn).toHaveBeenCalledTimes(1);

    status('SUBSCRIBED');
    status('CHANNEL_ERROR');
    await tick(61_000);
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('unmounted during a cut: no warning, no timer left', async () => {
    const hook = await mount();
    status('CHANNEL_ERROR');
    await tick(1000);
    hook.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await tick(120_000);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe.each([
  [
    'useRealtimeSubscription',
    (name: string) => useRealtimeSubscription({ channelName: name, table: 'orders' }),
  ],
  [
    'usePrivateBroadcast',
    (name: string) => usePrivateBroadcast({ topic: name, event: 'e', onMessage: () => undefined }),
  ],
])('%s: outage warning per channel', (_name, useChannel) => {
  beforeEach(() => {
    joins.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('gives two channels down at the same time their own timer', async () => {
    renderHook(() => useChannel('first'));
    renderHook(() => useChannel('second'));
    await tick(0);
    const [first, second] = joins;
    act(() => first('CHANNEL_ERROR'));
    await tick(5000);
    act(() => second('CHANNEL_ERROR'));
    await tick(55_000);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenLastCalledWith(expect.stringContaining('first'));
    await tick(5000);
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenLastCalledWith(expect.stringContaining('second'));
  });

  it('forgets the old channel when it changes during a cut', async () => {
    const hook = renderHook(({ name }) => useChannel(name), { initialProps: { name: 'first' } });
    await tick(0);
    status('CHANNEL_ERROR');
    await tick(1000);
    hook.rerender({ name: 'second' });
    await tick(0);
    expect(vi.getTimerCount()).toBe(0);
    await tick(120_000);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

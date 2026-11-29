// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup, waitFor } from '@testing-library/react';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

type BroadcastHandler = (message: { payload?: Record<string, unknown> }) => void;
let handler: BroadcastHandler | undefined;
const mockUnsubscribe = vi.fn();
const mockOn = vi.fn((_type: string, _filter: { event: string }, cb: BroadcastHandler) => {
  handler = cb;
  return channel;
});
const channel = {
  on: mockOn,
  subscribe: vi.fn(() => channel),
  unsubscribe: mockUnsubscribe,
};
const mockChannel = vi.fn<(topic: string, opts: unknown) => typeof channel>(() => channel);
const supabase = {
  realtime: { setAuth: vi.fn().mockResolvedValue(undefined) },
  channel: mockChannel,
  removeChannel: vi.fn(),
};
vi.mock('@/lib/supabase/client', () => ({ createClient: () => supabase }));

import { usePrivateBroadcast } from '../usePrivateBroadcast';

beforeEach(() => {
  vi.clearAllMocks();
  handler = undefined;
});
afterEach(() => cleanup());

describe('usePrivateBroadcast', () => {
  it('cree un canal PRIVE sur le sujet donne et ecoute l evenement donne', async () => {
    renderHook(() =>
      usePrivateBroadcast({ topic: 'kitchen:t1', event: 'change', onMessage: vi.fn() }),
    );
    await waitFor(() => expect(mockChannel).toHaveBeenCalledTimes(1));
    expect(mockChannel).toHaveBeenCalledWith('kitchen:t1', { config: { private: true } });
    expect(mockOn).toHaveBeenCalledWith('broadcast', { event: 'change' }, expect.any(Function));
    // Le jeton du membre est remis a Realtime AVANT de rejoindre le canal.
    expect(supabase.realtime.setAuth).toHaveBeenCalled();
  });

  it('transmet la charge du message, et {} quand elle manque', async () => {
    const onMessage = vi.fn();
    renderHook(() => usePrivateBroadcast({ topic: 'kitchen:t1', event: 'change', onMessage }));
    await waitFor(() => expect(handler).toBeDefined());
    handler?.({ payload: { order: 'k1' } });
    handler?.({});
    expect(onMessage).toHaveBeenNthCalledWith(1, { order: 'k1' });
    expect(onMessage).toHaveBeenNthCalledWith(2, {});
  });

  it('desactive: aucun canal', async () => {
    renderHook(() =>
      usePrivateBroadcast({
        topic: 'kitchen:t1',
        event: 'change',
        onMessage: vi.fn(),
        enabled: false,
      }),
    );
    await new Promise((r) => setTimeout(r, 25));
    expect(mockChannel).not.toHaveBeenCalled();
    expect(supabase.realtime.setAuth).not.toHaveBeenCalled();
  });

  it('au demontage: le canal est quitte', async () => {
    const { unmount } = renderHook(() =>
      usePrivateBroadcast({ topic: 'kitchen:t1', event: 'change', onMessage: vi.fn() }),
    );
    await waitFor(() => expect(mockChannel).toHaveBeenCalled());
    unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});

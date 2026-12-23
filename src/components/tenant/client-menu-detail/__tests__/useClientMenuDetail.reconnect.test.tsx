// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useClientMenuDetail, type ClientMenuDetailPageProps } from '../useClientMenuDetail';

// After a network cut the menu reads availability from the database: the server
// payload is cached and cannot be trusted to know.

type Payload = { eventType: string; new: unknown };
type Channel = { event: (payload: Payload) => void; status: (status: string) => void };
type ReadResult = { data: { id: string }[] | null; error: unknown };

const channels = vi.hoisted(() => new Map<string, Channel>());
const filters = vi.hoisted(() => [] as [string, unknown][]);
const read = vi.hoisted(() => vi.fn<() => Promise<ReadResult>>());
const refresh = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'fr' }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({ resolveAndFormatPrice: () => '' }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    realtime: { setAuth: () => Promise.resolve() },
    channel: (name: string) => {
      const entry: Channel = { event: () => {}, status: () => {} };
      channels.set(name, entry);
      const ch = {
        on: (_t: string, _f: unknown, cb: (payload: Payload) => void) => {
          entry.event = cb;
          return ch;
        },
        subscribe: (cb: (status: string) => void) => {
          entry.status = cb;
          return ch;
        },
        unsubscribe: vi.fn(),
      };
      return ch;
    },
    removeChannel: vi.fn(),
    from: (table: string) => {
      filters.push(['from', table]);
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters.push([column, value]);
          // The second filter ends the chain.
          return column === 'is_available' ? read() : query;
        },
      };
      return query;
    },
  }),
}));

// Server payload: "a" sold out, "b" available.
const server = [
  { id: 'a', name: 'Plat A', is_available: false },
  { id: 'b', name: 'Plat B', is_available: true },
];
const props = {
  tenant: { id: 't1', slug: 'resto' },
  venues: [],
  menus: [],
  zones: [],
  tables: [],
  categories: [],
  itemsByCategory: [{ id: 'c1', name: 'C', items: server }],
} as unknown as ClientMenuDetailPageProps;

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function mount() {
  const hook = renderHook(() => useClientMenuDetail(props));
  await tick(0);
  const items = channels.get('menu_items_realtime_t1')!;
  const categories = channels.get('categories_realtime_t1')!;
  act(() => {
    items.status('SUBSCRIBED');
    categories.status('SUBSCRIBED');
  });
  const shown = (id: string) =>
    hook.result.current.availabilityOverride.get(id) ??
    server.find((i) => i.id === id)!.is_available;
  const live = (id: string, is_available: boolean) =>
    act(() => items.event({ eventType: 'UPDATE', new: { id, is_available } }));
  const comeBack = async () => {
    act(() => {
      for (const channel of [items, categories]) {
        channel.status('CHANNEL_ERROR');
        channel.status('SUBSCRIBED');
      }
    });
    await tick(500);
  };
  const found = () => {
    act(() => hook.result.current.setSearchQuery('plat'));
    return hook.result.current.searchResults.map((i) => [i.id, i.is_available]);
  };
  return { shown, live, comeBack, found };
}

const soldOut = (...ids: string[]) => ({ data: ids.map((id) => ({ id })), error: null });

describe('menu, back after a network cut', () => {
  beforeEach(() => {
    channels.clear();
    filters.length = 0;
    read.mockReset();
    refresh.mockReset();
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('a dish sold out during the cut shows sold out', async () => {
    read.mockResolvedValue(soldOut('a', 'b'));
    const { shown, comeBack } = await mount();
    expect(shown('b')).toBe(true);
    await comeBack();
    expect(shown('b')).toBe(false);
  });

  it('a dish sold out in the server menu, available again during the cut, shows available', async () => {
    read.mockResolvedValue(soldOut());
    const { shown, comeBack } = await mount();
    expect(shown('a')).toBe(false);
    await comeBack();
    expect(shown('a')).toBe(true);
  });

  it('search shows the same availability as the list, live and after a cut', async () => {
    read.mockResolvedValue(soldOut('b'));
    const { live, comeBack, found } = await mount();
    expect(found()).toEqual([
      ['a', false],
      ['b', true],
    ]);
    live('b', false);
    expect(found()).toContainEqual(['b', false]);
    await comeBack();
    expect(found()).toEqual([
      ['a', true],
      ['b', false],
    ]);
  });

  it('one availability read, scoped to the restaurant, and one refresh for both channels', async () => {
    read.mockResolvedValue(soldOut());
    const { comeBack } = await mount();
    await comeBack();
    await tick(2000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(filters).toEqual([
      ['from', 'menu_items'],
      ['tenant_id', 't1'],
      ['is_available', false],
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a change received live during the read wins', async () => {
    let answer: (value: ReadResult) => void = () => {};
    read.mockReturnValue(new Promise<ReadResult>((resolve) => (answer = resolve)));
    const { shown, live, comeBack } = await mount();
    await comeBack();
    live('b', false);
    await act(async () => answer(soldOut()));
    expect(shown('b')).toBe(false);
    expect(shown('a')).toBe(true);
  });

  it('a failed read keeps what is shown: nothing becomes available again', async () => {
    read.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const { shown, live, comeBack } = await mount();
    live('b', false);
    await comeBack();
    expect(read).toHaveBeenCalledTimes(1);
    expect(shown('a')).toBe(false);
    expect(shown('b')).toBe(false);
  });

  it('a failed read is tried again, three times at most', async () => {
    const failure = { data: null, error: { message: 'offline' } };
    read.mockResolvedValueOnce(failure).mockResolvedValue(soldOut('a', 'b'));
    const { shown, comeBack } = await mount();
    await comeBack();
    expect(shown('b')).toBe(true);
    await tick(3000);
    expect(shown('b')).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);

    read.mockReset().mockResolvedValue(failure);
    await comeBack();
    await tick(30000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(shown('b')).toBe(false);
  });

  it('a dish opened from a link stays closed when the menu is refreshed', () => {
    const linked = { ...props, initialItemId: 'b' };
    const { result, rerender } = renderHook((p) => useClientMenuDetail(p), {
      initialProps: linked,
    });
    expect(result.current.selectedItem?.id).toBe('b');
    act(() => result.current.setSelectedItem(null));
    // What router.refresh() does: same menu, new array.
    rerender({ ...linked, itemsByCategory: [...props.itemsByCategory] });
    expect(result.current.selectedItem).toBeNull();
  });
});

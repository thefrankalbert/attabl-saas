// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  renderHook,
  waitFor,
  act,
  screen,
  cleanup,
  fireEvent,
} from '@testing-library/react';

// After a network cut the guest must not read "no order", and what was missed
// is read again.

const rpc = vi.hoisted(() => vi.fn());
const notifyOrderReady = vi.hoisted(() => vi.fn());
const joins = vi.hoisted(() => [] as ((status: string) => void)[]);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/sites/resto/orders',
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc,
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb?: (status: string) => void) => {
          if (cb) joins.push(cb);
          return ch;
        },
      };
      return ch;
    },
    removeChannel: vi.fn(),
  }),
}));
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ addToCart: vi.fn(), items: [] }) }));
vi.mock('@/components/tenant/cart/CartItemsList', () => ({ getCartItemKey: () => 'k' }));
vi.mock('@/hooks/useClientOrderNotification', () => ({
  useClientOrderNotification: () => ({
    notifyOrderReady,
    showReadyBanner: false,
    dismissBanner: vi.fn(),
    readyOrderNumber: null,
  }),
}));
vi.mock('@/lib/utils/reorder-lines', () => ({ planReorder: vi.fn() }));

import ClientOrders from '@/components/tenant/ClientOrders';
import { useClientOrders } from '../useClientOrders';

const row = (status: string) => ({
  id: 'o1',
  order_number: 'CMD-1',
  status,
  total: 3000,
  tip_amount: 0,
  table_number: '4',
  created_at: '2026-12-13T12:00:00Z',
  service_type: 'dine_in',
  order_items: [],
});
const ok = (status: string) => ({ data: [row(status)], error: null });
const down = { data: null, error: { message: 'offline' } };
const online = () => act(() => void window.dispatchEvent(new Event('online')));

const list = () => (
  <ClientOrders tenantSlug="resto" tenantId="t1" currency="XOF" showHistory={false} />
);
const mountHook = () =>
  renderHook(() =>
    useClientOrders({ tenantSlug: 'resto', tenantId: 't1', currency: 'XOF', showHistory: false }),
  );

describe('orders list, network cut', () => {
  beforeEach(() => {
    rpc.mockReset();
    notifyOrderReady.mockReset();
    joins.length = 0;
    localStorage.setItem('attabl_resto_order_ids', JSON.stringify(['o1']));
  });
  afterEach(cleanup);

  it('a failure shows the error and Retry, not the empty state', async () => {
    rpc.mockResolvedValueOnce(down).mockResolvedValue({ data: [], error: null });
    render(list());
    await screen.findByText('errorHint');
    expect(screen.queryByText('noOrders')).toBeNull();
    fireEvent.click(screen.getByText('retry'));
    await screen.findByText('noOrders');
  });

  it('a rejected read does the same', async () => {
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    render(list());
    await screen.findByText('errorHint');
    expect(screen.queryByText('noOrders')).toBeNull();
  });

  it('network back reloads the list', async () => {
    rpc.mockResolvedValueOnce(down).mockResolvedValue(ok('preparing'));
    const { result } = mountHook();
    await waitFor(() => expect(result.current.loading).toBe(false));
    online();
    await waitFor(() => expect(result.current.displayedOrders).toHaveLength(1));
    expect(result.current.loadFailed).toBe(false);
  });

  it('network back reads the active status again and raises the "ready" alert', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockResolvedValue(ok('ready'));
    const { result } = mountHook();
    await waitFor(() => expect(result.current.displayedOrders).toHaveLength(1));
    online();
    await waitFor(() => expect(result.current.displayedOrders[0].status).toBe('ready'));
    expect(notifyOrderReady).toHaveBeenCalledWith('CMD-1');
    expect(result.current.loading).toBe(false);
  });

  it('a channel re-join reads the status again', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockResolvedValue(ok('ready'));
    const { result } = mountHook();
    await waitFor(() => expect(joins).toHaveLength(1));
    act(() => joins[0]('SUBSCRIBED'));
    expect(rpc).toHaveBeenCalledTimes(1);
    act(() => joins[0]('SUBSCRIBED'));
    await waitFor(() => expect(result.current.displayedOrders[0].status).toBe('ready'));
  });
});

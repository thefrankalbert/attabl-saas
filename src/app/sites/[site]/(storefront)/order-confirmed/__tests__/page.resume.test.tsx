// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act, screen, cleanup } from '@testing-library/react';

const rpc = vi.hoisted(() => vi.fn());
const notifyOrderReady = vi.hoisted(() => vi.fn());
const joins = vi.hoisted(() => [] as ((status: string) => void)[]);

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('orderId=o1&view=tracking'),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/sites/resto/order-confirmed',
}));
vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  useTranslations: () => (key: string) => key,
  useLocale: () => 'fr',
}));
vi.mock('@/contexts/TenantContext', () => ({
  useTenant: () => ({ slug: 'resto', tenantId: 't1', tenant: { currency: 'XOF' } }),
}));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({ formatDisplayPrice: (n: number) => String(n) }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useClientOrderNotification', () => ({
  useClientOrderNotification: () => ({
    requestPermission: vi.fn(),
    permissionState: 'granted',
    notifyOrderReady,
    showReadyBanner: false,
    dismissBanner: vi.fn(),
    readyOrderNumber: null,
  }),
}));
vi.mock('@/components/tenant/app-shell/AppNavBar', () => ({ AppNavBar: () => null }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc,
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb: (status: string) => void) => {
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

import OrderConfirmedPage from '../page';

const ok = (status: string) => ({
  data: [
    {
      id: 'o1',
      order_number: 'CMD-1',
      status,
      total: 3000,
      table_number: '4',
      created_at: '2026-12-13T12:00:00Z',
      order_items: [],
    },
  ],
  error: null,
});
const online = () => act(() => void window.dispatchEvent(new Event('online')));

describe('order confirmation, network cut', () => {
  beforeEach(() => {
    rpc.mockReset();
    notifyOrderReady.mockReset();
    joins.length = 0;
  });
  afterEach(cleanup);

  it('network back reads the status again', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockResolvedValue(ok('ready'));
    render(<OrderConfirmedPage />);
    await waitFor(() => expect(screen.getAllByText('stepPreparing').length).toBeGreaterThan(0));
    online();
    await waitFor(() => expect(notifyOrderReady).toHaveBeenCalledWith('CMD-1'));
  });

  it('a channel re-join reads the status again', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockResolvedValue(ok('ready'));
    render(<OrderConfirmedPage />);
    await waitFor(() => expect(screen.getAllByText('stepPreparing').length).toBeGreaterThan(0));
    act(() => joins[0]('SUBSCRIBED'));
    act(() => joins[0]('SUBSCRIBED'));
    await waitFor(() => expect(notifyOrderReady).toHaveBeenCalledWith('CMD-1'));
  });

  it('after a failure, network back loads the order without flashing "not found"', async () => {
    let answer: (value: unknown) => void = () => {};
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<OrderConfirmedPage />);
    await screen.findByText('errorHint');
    online();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('orderNotFound')).toBeNull();
    await act(async () => answer(ok('preparing')));
    expect(screen.getAllByText('stepPreparing').length).toBeGreaterThan(0);
  });
});

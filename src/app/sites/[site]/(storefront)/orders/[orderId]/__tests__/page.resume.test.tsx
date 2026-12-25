// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act, screen, cleanup, fireEvent } from '@testing-library/react';

const rpc = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ orderId: 'o1' }),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/sites/resto/orders/o1',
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
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ addToCart: vi.fn(), items: [] }) }));
vi.mock('@/components/tenant/cart/CartItemsList', () => ({ getCartItemKey: () => 'k' }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/utils/reorder-lines', () => ({ planReorder: vi.fn() }));
vi.mock('@/components/tenant/app-shell/AppNavBar', () => ({ AppNavBar: () => null }));
vi.mock('@/components/tenant/order-detail/OrderDetailAmounts', () => ({
  OrderDetailAmounts: () => null,
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc }) }));

import OrderDetailPage from '../page';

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
const down = { data: null, error: { message: 'offline' } };
const online = () => act(() => void window.dispatchEvent(new Event('online')));

describe('order detail, network cut', () => {
  // Braces: a function returned by beforeEach would run as a teardown.
  beforeEach(() => {
    rpc.mockReset();
  });
  afterEach(cleanup);

  it('a failure is not "order not found", and Retry reads again', async () => {
    rpc.mockResolvedValueOnce(down).mockResolvedValue(ok('served'));
    render(<OrderDetailPage />);
    await screen.findByText('errorHint');
    expect(screen.queryByText('orderNotFound')).toBeNull();
    fireEvent.click(screen.getByText('retry'));
    await screen.findByText('orderServedTitle');
  });

  it('a rejected read shows the error too', async () => {
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<OrderDetailPage />);
    await screen.findByText('errorHint');
  });

  it('a missing order still reads "order not found"', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    render(<OrderDetailPage />);
    await screen.findByText('orderNotFound');
    expect(screen.queryByText('errorHint')).toBeNull();
  });

  it('network back reads the order again', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockResolvedValue(ok('served'));
    render(<OrderDetailPage />);
    await screen.findByText('orderSent');
    online();
    await screen.findByText('orderServedTitle');
  });

  it('a failed silent read keeps the order on screen', async () => {
    rpc.mockResolvedValueOnce(ok('preparing')).mockRejectedValue(new TypeError('offline'));
    render(<OrderDetailPage />);
    await screen.findByText('orderSent');
    online();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.getByText('orderSent')).toBeTruthy();
    expect(screen.queryByText('errorHint')).toBeNull();
  });
});

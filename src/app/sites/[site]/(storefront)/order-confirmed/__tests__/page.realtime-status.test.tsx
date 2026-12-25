// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';

// Audit securite du 2026-12-13 (L1-B7): sur la page de confirmation, un
// evenement "ready" forge sur le canal public order:<id> ne doit pas lancer
// l'alerte "prete". Seul le statut relu par get_orders_for_tracking compte.

const rpc = vi.hoisted(() => vi.fn());
const notifyOrderReady = vi.hoisted(() => vi.fn());
const handlers = vi.hoisted(() => new Map<string, (m: { payload: unknown }) => void>());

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
    channel: (topic: string) => {
      const ch = {
        on: (_t: string, _f: unknown, cb: (m: { payload: unknown }) => void) => {
          handlers.set(topic, cb);
          return ch;
        },
        subscribe: () => ch,
        unsubscribe: vi.fn(),
      };
      return ch;
    },
    removeChannel: vi.fn(),
  }),
}));

import OrderConfirmedPage from '../page';

const ligne = (status: string) => ({
  id: 'o1',
  order_number: 'CMD-1',
  status,
  total: 3000,
  tip_amount: 0,
  subtotal: 3000,
  discount_amount: 0,
  tax_amount: 0,
  service_charge_amount: 0,
  table_number: '4',
  created_at: '2026-12-13T12:00:00Z',
  order_items: [],
});

async function monter() {
  render(<OrderConfirmedPage />);
  await waitFor(() => expect(handlers.has('order:o1')).toBe(true));
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
}

describe('page de confirmation, statut en direct relu en base', () => {
  beforeEach(() => {
    rpc.mockReset();
    notifyOrderReady.mockReset();
    handlers.clear();
  });

  it('un "ready" forge ne lance pas l alerte: la base dit "pending"', async () => {
    rpc.mockResolvedValue({ data: [ligne('pending')], error: null });
    await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o1', status: 'ready' } }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await act(async () => {});

    expect(notifyOrderReady).not.toHaveBeenCalled();
  });

  it('un evenement pour une autre commande est ignore', async () => {
    rpc.mockResolvedValue({ data: [ligne('pending')], error: null });
    await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o2', status: 'ready' } }));
    await act(async () => {});

    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('temoin: quand la base dit "ready", l alerte part', async () => {
    rpc.mockResolvedValueOnce({ data: [ligne('preparing')], error: null });
    rpc.mockResolvedValue({ data: [ligne('ready')], error: null });
    await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o1', status: 'ready' } }));

    await waitFor(() => expect(notifyOrderReady).toHaveBeenCalledWith('CMD-1'));
  });
});

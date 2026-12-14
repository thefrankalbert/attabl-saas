// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// Audit securite du 2026-12-13 (L1-B7): le canal order:<id> est public. Un
// evenement "ready" forge ne doit ni afficher "prete" ni declencher l'alerte:
// seul le statut relu par get_orders_for_tracking compte.

const rpc = vi.hoisted(() => vi.fn());
const notifyOrderReady = vi.hoisted(() => vi.fn());
const handlers = vi.hoisted(() => new Map<string, (m: { payload: unknown }) => void>());

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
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
      };
      return ch;
    },
    removeChannel: vi.fn(),
  }),
}));
vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({ addToCart: vi.fn(), items: [] }),
}));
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

import { useClientOrders } from '../useClientOrders';

const ligne = (status: string) => ({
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

async function monter() {
  const hook = renderHook(() =>
    useClientOrders({ tenantSlug: 'resto', tenantId: 't1', currency: 'XOF', showHistory: false }),
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await waitFor(() => expect(handlers.has('order:o1')).toBe(true));
  return hook;
}

describe('useClientOrders, statut en direct relu en base', () => {
  beforeEach(() => {
    rpc.mockReset();
    notifyOrderReady.mockReset();
    handlers.clear();
    localStorage.setItem('attabl_resto_order_ids', JSON.stringify(['o1']));
  });

  it('un "ready" forge est ignore: la base dit toujours "pending"', async () => {
    rpc.mockResolvedValue({ data: [ligne('pending')], error: null });
    const { result } = await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o1', status: 'ready' } }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));

    expect(result.current.displayedOrders[0].status).toBe('pending');
    expect(notifyOrderReady).not.toHaveBeenCalled();
  });

  it('un statut inconnu ne declenche meme pas de relecture', async () => {
    rpc.mockResolvedValue({ data: [ligne('pending')], error: null });
    const { result } = await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o1', status: '<b>pret</b>' } }));
    await Promise.resolve();

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(result.current.displayedOrders[0].status).toBe('pending');
  });

  it('temoin: quand la base dit "ready", le statut change et l alerte part', async () => {
    rpc.mockResolvedValueOnce({ data: [ligne('preparing')], error: null });
    rpc.mockResolvedValue({ data: [ligne('ready')], error: null });
    const { result } = await monter();

    act(() => handlers.get('order:o1')!({ payload: { id: 'o1', status: 'ready' } }));

    await waitFor(() => expect(result.current.displayedOrders[0].status).toBe('ready'));
    expect(notifyOrderReady).toHaveBeenCalledWith('CMD-1');
  });
});

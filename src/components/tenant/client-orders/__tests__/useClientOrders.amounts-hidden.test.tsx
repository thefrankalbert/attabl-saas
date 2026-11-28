// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const rpc = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ rpc, channel: vi.fn(), removeChannel: vi.fn() }),
}));
vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({ addToCart: vi.fn(), items: [] }),
}));
vi.mock('@/components/tenant/cart/CartItemsList', () => ({ getCartItemKey: () => 'k' }));
vi.mock('@/hooks/useClientOrderNotification', () => ({
  useClientOrderNotification: () => ({
    notifyOrderReady: vi.fn(),
    showReadyBanner: false,
    dismissBanner: vi.fn(),
    readyOrderNumber: null,
  }),
}));
vi.mock('@/lib/utils/reorder-lines', () => ({ planReorder: vi.fn() }));

import { useClientOrders } from '../useClientOrders';

const ligne = (id: string, total: number | null, price: number | null) => ({
  id,
  order_number: `CMD-${id}`,
  status: 'delivered',
  total,
  tip_amount: null,
  table_number: '4',
  created_at: '2026-11-01T12:00:00Z',
  service_type: 'dine_in',
  order_items: [
    { item_name: 'Brochettes', quantity: 2, price_at_order: price, menu_item_id: null },
  ],
});

async function charger() {
  const { result } = renderHook(() =>
    useClientOrders({ tenantSlug: 'resto', tenantId: 't1', currency: 'XOF', showHistory: true }),
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result.current.displayedOrders;
}

describe('useClientOrders, montants masques apres 24 heures', () => {
  beforeEach(() => {
    rpc.mockReset();
    localStorage.setItem('attabl_resto_order_ids', JSON.stringify(['vieille', 'recente']));
  });

  it('une ligne avec total NULL devient amountsHidden: true, sans prix inventes', async () => {
    rpc.mockResolvedValue({ data: [ligne('vieille', null, null)], error: null });
    const [commande] = await charger();

    expect(commande.amountsHidden).toBe(true);
    expect(commande.items[0].name).toBe('Brochettes');
    expect(commande.items[0].quantity).toBe(2);
  });

  it('une ligne avec montants (temoin) reste amountsHidden: false', async () => {
    rpc.mockResolvedValue({ data: [ligne('recente', 3000, 1500)], error: null });
    const [commande] = await charger();

    expect(commande.amountsHidden).toBe(false);
    expect(commande.total).toBe(3000);
  });

  it('un total de 0 reel n est PAS un montant masque (seul NULL masque)', async () => {
    rpc.mockResolvedValue({ data: [ligne('recente', 0, 0)], error: null });
    const [commande] = await charger();

    expect(commande.amountsHidden).toBe(false);
  });
});

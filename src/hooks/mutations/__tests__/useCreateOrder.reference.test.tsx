// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCreateOrder } from '../useCreateOrder';

const submitOrder = vi.fn();
vi.mock('@/lib/offline/submit-order', () => ({
  submitOrder: (args: unknown) => submitOrder(args),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient();
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const input = {
  clientRequestId: '11111111-2222-4333-8444-555555555555',
  status: 'pending' as const,
  service_type: 'takeaway',
  items: [{ menu_item_id: '550e8400-e29b-41d4-a716-446655440000', quantity: 1 }],
};

/** Body actually sent to /api/orders/pos. */
const sentBody = () => (submitOrder.mock.calls[0][0] as { body: Record<string, unknown> }).body;

describe('useCreateOrder - reference de la transaction (ordre 2026-12-05)', () => {
  beforeEach(() => {
    submitOrder.mockReset();
    submitOrder.mockResolvedValue({
      status: 'sent',
      data: { success: true, orderId: 'o1', orderNumber: '1', total: 0, paid: true },
    });
  });

  it('envoie le moyen ET la reference saisie a la route caisse', async () => {
    const { result } = renderHook(() => useCreateOrder('t1'), { wrapper });
    await result.current.mutateAsync({
      ...input,
      payment_method: 'moov_money',
      payment_reference: 'MOOV-2412',
    });
    expect(sentBody()).toMatchObject({
      payment_method: 'moov_money',
      payment_reference: 'MOOV-2412',
    });
  });

  it('temoin : vente en especes, aucune reference envoyee', async () => {
    const { result } = renderHook(() => useCreateOrder('t1'), { wrapper });
    await result.current.mutateAsync({ ...input, payment_method: 'cash' });
    expect(sentBody().payment_reference).toBeUndefined();
  });
});

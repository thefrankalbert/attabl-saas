// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Order } from '@/types/admin.types';

const handleStatusUpdate = vi.fn();
vi.mock('../order-details/useOrderDetails', () => ({
  useOrderDetails: () => ({ showPayment: true, setShowPayment: vi.fn(), handleStatusUpdate }),
}));
vi.mock('../order-details/OrderInfoHeader', () => ({ OrderInfoHeader: () => null }));
vi.mock('../order-details/OrderItemsList', () => ({ OrderItemsList: () => null }));
vi.mock('../order-details/OrderActionsPanel', () => ({ OrderActionsPanel: () => null }));
vi.mock('../PaymentModal', () => ({
  default: ({ onSuccess }: { onSuccess: () => void }) => (
    <div role="button" onClick={onSuccess}>
      payer
    </div>
  ),
}));

import OrderDetails from '../OrderDetails';

const onClose = vi.fn();
const onUpdate = vi.fn();
const payer = (status: Order['status']) => {
  render(
    <OrderDetails
      order={{ id: 'o1', tenant_id: 't1', status } as Order}
      onClose={onClose}
      onUpdate={onUpdate}
    />,
  );
  fireEvent.click(screen.getByText('payer'));
};

describe('OrderDetails: encaisser depuis la fiche', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it.each(['pending', 'preparing'] as const)(
    'laisse en cuisine une commande payee au statut %s',
    (status) => {
      payer(status);
      expect(handleStatusUpdate).not.toHaveBeenCalled();
      expect(onUpdate).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
  );

  it('marque servie une commande prete et ferme la fiche une seule fois', () => {
    payer('ready');
    expect(handleStatusUpdate).toHaveBeenCalledExactlyOnceWith('delivered', false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ne resert pas une commande deja servie', () => {
    payer('delivered');
    expect(handleStatusUpdate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

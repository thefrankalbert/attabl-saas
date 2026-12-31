// @vitest-environment happy-dom
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePOSData } from '../usePOSData';

const mutateAsync = vi.fn();
const toast = vi.fn();
const invalidateQueries = vi.hoisted(() => vi.fn());
type Abonnement = { table: string; onReconnect?: () => void };
const abonnements = vi.hoisted(() => [] as Abonnement[]);

const offerReceipt = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useOfferReceipt', () => ({ useOfferReceipt: () => offerReceipt }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries }),
}));
vi.mock('@/hooks/queries', () => ({
  useMenuItems: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useCategories: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/mutations', () => ({ useCreateOrder: () => ({ mutateAsync }) }));
vi.mock('@/hooks/usePosExtras', () => ({
  usePosExtras: () => ({
    currency: 'XOF',
    taxConfig: { enableTax: false, taxRate: 0, enableServiceCharge: false, serviceChargeRate: 0 },
    enableCoupons: false,
    suggestions: [],
    zones: [],
    allTables: [],
    extrasLoaded: true,
    extrasError: false,
    retryExtras: vi.fn(),
  }),
}));
vi.mock('@/hooks/useTillNumber', () => ({
  useTillNumber: () => ({ tillNumber: 1, advance: vi.fn() }),
}));
vi.mock('@/hooks/usePosOccupancy', () => ({
  usePosOccupancy: () => ({ occupiedTableNumbers: new Set(), loadOccupancy: vi.fn() }),
}));
vi.mock('@/hooks/usePosCoupon', () => ({
  usePosCoupon: () => ({
    couponCode: '',
    setCouponCode: vi.fn(),
    appliedCoupon: null,
    setAppliedCoupon: vi.fn(),
    couponLoading: false,
    couponError: null,
    setCouponError: vi.fn(),
    validateCoupon: vi.fn(),
    removeCoupon: vi.fn(),
  }),
}));
vi.mock('@/hooks/usePosCartState', () => ({
  usePosCartState: () => ({
    cart: [{ id: 'm1', name: 'Plat', price: 1000, quantity: 1 }],
    setCart: vi.fn(),
    addToCart: vi.fn(),
    updateQuantity: vi.fn(),
    clearCart: vi.fn(),
    editingNotes: null,
    setEditingNotes: vi.fn(),
    notesText: '',
    setNotesText: vi.fn(),
    saveNotes: vi.fn(),
    total: 1000,
  }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ levels: {} }) }));
vi.mock('@/hooks/useRealtimeSubscription', () => ({
  useRealtimeSubscription: (options: Abonnement) => abonnements.push(options),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useSessionState', () => ({
  useSessionState: <T,>(_key: string, initial: T) => useState<T>(initial),
}));

describe('usePOSData - reference de la transaction (ordre 2026-12-05)', () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    toast.mockReset();
  });

  it('transmet le moyen et la reference saisie a la creation de la vente', async () => {
    mutateAsync.mockResolvedValue({ orderId: 'o1', orderNumber: '1', total: 1000, paid: true });
    const { result } = renderHook(() => usePOSData('t1'));
    await act(() =>
      result.current.handleOrder({
        paymentData: { paymentMethod: 'wave', tipAmount: 0, paymentReference: 'MP-2412' },
      }),
    );
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ payment_method: 'wave', payment_reference: 'MP-2412' }),
    );
    // Encaissee : le recu est propose tout de suite.
    expect(offerReceipt).toHaveBeenCalledWith('t1', 'o1');
  });

  it('vente deja payee avec un autre moyen : la caisse le dit, sans annoncer un nouveau paiement', async () => {
    mutateAsync.mockResolvedValue({
      orderId: 'o1',
      orderNumber: '1',
      total: 1000,
      paid: true,
      recordedMethod: 'cash',
    });
    const { result } = renderHook(() => usePOSData('t1'));
    await act(() =>
      result.current.handleOrder({
        paymentData: { paymentMethod: 'wave', tipAmount: 0, paymentReference: 'MP-2412' },
      }),
    );
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'alreadyPaidWith', variant: 'destructive' }),
    );
    expect(offerReceipt).not.toHaveBeenCalled();
  });

  it('paiement refuse par le serveur : la caisse affiche la raison', async () => {
    mutateAsync.mockResolvedValue({
      orderId: 'o1',
      orderNumber: '1',
      total: 1000,
      paid: false,
      paymentErrorCode: 'reference_used',
    });
    const { result } = renderHook(() => usePOSData('t1'));
    await act(() =>
      result.current.handleOrder({
        paymentData: { paymentMethod: 'wave', tipAmount: 0, paymentReference: 'MP-2412' },
      }),
    );
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'paymentNotRecorded',
        description: expect.stringContaining('paymentReferenceUsed'),
        variant: 'destructive',
      }),
    );
  });
});

describe('usePOSData - retour apres une coupure', () => {
  it('relit le menu: un plat epuise pendant la coupure ne reste pas en vente', () => {
    abonnements.length = 0;
    invalidateQueries.mockReset();
    renderHook(() => usePOSData('t1'));
    abonnements.find((a) => a.table === 'menu_items')?.onReconnect?.();
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['menu-items', 't1'] });
  });
});

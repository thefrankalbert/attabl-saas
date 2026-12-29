// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Order } from '@/types/admin.types';
import messages from '@/messages/fr-FR.json';

// Le recu ne doit jamais retomber en silence sur le dernier moyen: sans registre
// charge, un message clair s'affiche, rien ne s'imprime, l'echec est journalise.

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  printReceipt: vi.fn<(o: unknown, t: unknown, s: unknown) => boolean>(() => true),
  printInvoice: vi.fn<(o: unknown, t: unknown, z: unknown, s: unknown) => boolean>(() => true),
  getSummary: vi.fn(),
  logError: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  // Les vrais textes de 'admin' : une cle absente s'afficherait telle quelle a l'ecran.
  useTranslations: (ns: string) => (key: string) =>
    ns === 'admin' ? (messages.admin as Record<string, unknown>)[key] : key,
  useLocale: () => 'fr-FR',
}));
vi.mock('@/app/actions/orders', () => ({
  actionGetPaymentSummary: m.getSummary,
  actionUpdateOrderStatus: m.updateStatus,
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }));
vi.mock('@/lib/printing/receipt', () => ({ printReceipt: m.printReceipt }));
vi.mock('@/lib/printing/invoice-html', () => ({ printInvoice: m.printInvoice }));
vi.mock('@/lib/printing/kitchen-ticket', () => ({ printKitchenTicket: vi.fn() }));
vi.mock('@/hooks/useSegmentTerms', () => ({ useSegmentTerms: () => ({}) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: m.logError } }));

import { useOrderDetails } from '../useOrderDetails';

const order = { id: 'o1', tenant_id: 't1', status: 'ready', items: [] } as unknown as Order;

const onClose = vi.fn();

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => useOrderDetails({ order, onClose, onUpdate: vi.fn(), currency: 'XAF' }),
    { wrapper },
  );
  return { ...hook, client };
}

describe('useOrderDetails: recu et registre des paiements', () => {
  beforeEach(() => vi.clearAllMocks());

  it('registre pas encore charge: message clair, rien ne s imprime', () => {
    m.getSummary.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    act(() => result.current.handlePrintReceipt());
    expect(m.printReceipt).not.toHaveBeenCalled();
    expect(m.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'receiptPaymentsUnavailable', variant: 'destructive' }),
    );
  });

  it('registre en echec: meme message et echec journalise', async () => {
    m.getSummary.mockResolvedValue({ error: 'Erreur interne' });
    const { result } = setup();
    await waitFor(() => expect(m.logError).toHaveBeenCalled());
    act(() => result.current.handlePrintReceipt());
    expect(m.printReceipt).not.toHaveBeenCalled();
    expect(m.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'receiptPaymentsUnavailable' }),
    );
  });

  it('temoin positif: registre charge, le recu recoit le resume', async () => {
    const summary = { orderId: 'o1', due: 8500, tenders: [], paymentStatus: 'paid' };
    m.getSummary.mockResolvedValue({ summary });
    const { result } = setup();
    await waitFor(() => {
      act(() => result.current.handlePrintReceipt());
      expect(m.printReceipt).toHaveBeenCalled();
    });
    expect(m.printReceipt.mock.calls[0]?.[2]).toEqual(summary);
  });
});

// Un remboursement partiel ne se lit que dans le registre : sans lui, la facture
// sortirait au total complet sans le dire.
describe('useOrderDetails: facture et registre des paiements', () => {
  beforeEach(() => vi.clearAllMocks());
  const refus = () =>
    expect(m.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'receiptPaymentsUnavailable', variant: 'destructive' }),
    );

  it('registre pas encore charge: message clair, aucune facture', () => {
    m.getSummary.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    act(() => result.current.handlePrintInvoice());
    expect(m.printInvoice).not.toHaveBeenCalled();
    refus();
  });

  it('registre en echec: message clair, aucune facture', async () => {
    m.getSummary.mockResolvedValue({ error: 'Erreur interne' });
    const { result } = setup();
    await waitFor(() => expect(m.logError).toHaveBeenCalled());
    act(() => result.current.handlePrintInvoice());
    expect(m.printInvoice).not.toHaveBeenCalled();
    refus();
  });

  it('relecture en cours apres un remboursement: l ancien registre ne sert pas', async () => {
    m.getSummary.mockResolvedValueOnce({ summary: { orderId: 'o1', refunded: 0, net: 8500 } });
    const { result, client } = setup();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    m.getSummary.mockReturnValue(new Promise(() => {}));
    act(() => void client.invalidateQueries());
    await waitFor(() => {
      m.toast.mockClear();
      m.printInvoice.mockClear();
      act(() => result.current.handlePrintInvoice());
      expect(m.printInvoice).not.toHaveBeenCalled();
      refus();
    });
  });

  it('relecture en echec apres un remboursement: l ancien registre ne sert pas', async () => {
    m.getSummary.mockResolvedValueOnce({ summary: { orderId: 'o1', refunded: 0, net: 8500 } });
    const { result, client } = setup();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    m.getSummary.mockResolvedValue({ error: 'Erreur interne' });
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(m.logError).toHaveBeenCalled());
    act(() => result.current.handlePrintInvoice());
    expect(m.printInvoice).not.toHaveBeenCalled();
    refus();
  });

  it('temoin positif: registre charge, la facture recoit le resume', async () => {
    const summary = { orderId: 'o1', refunded: 2000, net: 6500, tenders: [] };
    m.getSummary.mockResolvedValue({ summary });
    const { result } = setup();
    await waitFor(() => {
      act(() => result.current.handlePrintInvoice());
      expect(m.printInvoice).toHaveBeenCalled();
    });
    expect(m.printInvoice.mock.calls[0]?.[3]).toEqual(summary);
  });
});

describe('useOrderDetails: changement de statut', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [true, 1],
    [false, 0],
  ])('servie, fermeture demandee %s : %i fermeture', async (close, times) => {
    m.getSummary.mockReturnValue(new Promise(() => {}));
    m.updateStatus.mockResolvedValue({ success: true });
    const { result } = setup();
    await act(() => result.current.handleStatusUpdate('delivered', close));
    expect(onClose).toHaveBeenCalledTimes(times);
  });

  it('refus : nomme le statut, pour ne pas faire croire a un paiement rate', async () => {
    m.getSummary.mockReturnValue(new Promise(() => {}));
    m.updateStatus.mockResolvedValue({ error: 'coupure' });
    const { result } = setup();
    await act(() => result.current.handleStatusUpdate('delivered'));
    expect(m.toast).toHaveBeenLastCalledWith({
      title: 'Erreur lors de la mise à jour du statut',
      variant: 'destructive',
    });
  });
});

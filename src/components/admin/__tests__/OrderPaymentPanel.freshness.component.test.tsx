// @vitest-environment happy-dom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeQueryClient } from '@/components/providers/QueryProvider';
import messages from '@/messages/fr-FR.json';
import type { PaymentSummary, PaymentTender } from '@/services/payment.types';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import OrderPaymentPanel from '../OrderPaymentPanel';

const h = vi.hoisted(() => ({
  read: vi.fn(),
  record: vi.fn(),
  refund: vi.fn(),
  toast: vi.fn(),
  askOverride: vi.fn(),
  mode: 'direct',
}));
vi.mock('@/app/actions/comp-cancel', () => ({ actionCancelComp: vi.fn() }));
vi.mock('@/app/actions/orders', () => ({
  actionGetPaymentSummary: h.read,
  actionRecordTender: h.record,
  actionRefundOrder: h.refund,
}));
vi.mock('@/components/admin/orders/CompOrderDialog', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/OrderNotesSection', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/AttachToHouseAccount', () => ({ default: () => null }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/lib/admin-roles', async (original) => ({
  ...(await original<typeof import('@/lib/admin-roles')>()),
  actMode: () => h.mode,
}));
vi.mock('@/components/admin/useManagerOverride', () => ({
  useManagerOverride: () => ({ askOverride: h.askOverride, overrideDialog: null }),
}));

/** La base : une note de 9000 et son registre. */
let ledger: PaymentTender[] = [];
const row = (amount: number, clientRequestId: string | null = null): PaymentTender => ({
  id: `p${ledger.length}`,
  amount,
  method: 'cash',
  status: 'completed',
  reference: null,
  cashTendered: null,
  clientRequestId,
  createdBy: null,
  createdAt: '2026-12-24T10:00:00Z',
});
const state = (): PaymentSummary => {
  const net = ledger.reduce((sum, t) => sum + (t.status === 'refunded' ? -t.amount : t.amount), 0);
  return {
    orderId: 'o1',
    due: 9000,
    completed: net,
    refunded: 0,
    net,
    paymentStatus: net === 0 ? 'pending' : net < 9000 ? 'partial' : 'paid',
    tenders: [...ledger],
  };
};

const open = (client = makeQueryClient()) => {
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="fr-FR" messages={messages}>
        <PermissionsProvider
          postes={['manager']}
          levels={getEffectiveLevels({ postes: ['manager'], permission_overrides: {} })}
        >
          <PaymentMethodsProvider methods={['cash']}>
            <OrderPaymentPanel tenantId="t" orderId="o1" currency="XAF" onUpdate={() => {}} />
          </PaymentMethodsProvider>
        </PermissionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return client;
};
const pay = async (amount: string) => {
  fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: amount } });
  fireEvent.click(screen.getByRole('button', { name: /Enregistrer le paiement/ }));
};
const toasted = (title: RegExp) =>
  waitFor(() =>
    expect(h.toast.mock.calls.map(([x]) => String(x.title)).join(' | ')).toMatch(title),
  );
const keyOf = (call: number): string => h.record.mock.calls[call][4];

describe('fiche de paiement : la base est relue avant tout encaissement (D12, D6)', () => {
  beforeEach(() => {
    ledger = [];
    h.mode = 'direct';
    vi.clearAllMocks();
    h.read.mockImplementation(async () => ({ summary: state() }));
    h.record.mockImplementation(async (_t, _o, amount: number, _m, key: string) => {
      ledger.push(row(amount, key));
      return { success: true };
    });
  });
  afterEach(cleanup);

  it('ouverture : une copie recente de l appareil ne permet pas d encaisser avant la relecture', async () => {
    const client = makeQueryClient();
    client.setQueryData(['paymentSummary', 't', 'o1'], state(), { updatedAt: Date.now() - 1000 });
    ledger = [row(3000)];
    let answer: (v: unknown) => void = () => {};
    h.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    open(client);
    expect(screen.getByText(/Reste à payer/)).toHaveTextContent(/9.?000/);
    expect(screen.queryByLabelText('Montant')).toBeNull();
    answer({ summary: state() });
    expect(await screen.findByLabelText('Montant')).toHaveAttribute('placeholder', '6000');
  });

  it('copie de l appareil restauree APRES l ouverture (IndexedDB) : pas une lecture fraiche', async () => {
    let answer: (v: unknown) => void = () => {};
    h.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const client = open();
    const old = state();
    ledger = [row(3000)];
    act(() => {
      client.setQueryData(['paymentSummary', 't', 'o1'], old, { updatedAt: Date.now() - 60_000 });
    });
    expect(await screen.findByText(/Reste à payer/)).toHaveTextContent(/9.?000/);
    expect(screen.queryByLabelText('Montant')).toBeNull();
    answer({ summary: state() });
    expect(await screen.findByLabelText('Montant')).toHaveAttribute('placeholder', '6000');
  });

  it('deux appareils : A encaisse pendant que B a la fiche ouverte, B n envoie rien', async () => {
    open();
    await screen.findByLabelText('Montant');
    ledger = [row(3000)];
    await pay('9000');
    await toasted(/ont changé/);
    expect(h.record).not.toHaveBeenCalled();
    expect(await screen.findByText(/Reste à payer/)).toHaveTextContent(/6.?000/);
  });

  it('reponse perdue, geste inscrit : dit deja enregistre, puis nouvelle cle', async () => {
    h.record.mockImplementationOnce(async (_t, _o, amount: number, _m, key: string) => {
      ledger.push(row(amount, key));
      throw new TypeError('Failed to fetch');
    });
    open();
    await pay('3000');
    await toasted(/Déjà enregistré/);
    expect(screen.getByLabelText('Montant')).toHaveValue(null);
    await pay('3000');
    await waitFor(() => expect(h.record).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).not.toBe(keyOf(0));
    expect(ledger).toHaveLength(2);
  });

  it('erreur, geste absent de la base : meme cle, meme si le montant change', async () => {
    h.record.mockResolvedValueOnce({ error: 'Erreur interne' });
    open();
    await pay('3000');
    await toasted(/Erreur lors du paiement/);
    await waitFor(() => expect(screen.getByLabelText('Montant')).toBeEnabled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Enregistrer le paiement/ })).toBeEnabled(),
    );
    await pay('4000');
    await waitFor(() => expect(h.record).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('la relecture echoue aussi : rien de possible, message clair, meme cle au retour', async () => {
    h.record.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    open();
    await screen.findByLabelText('Montant');
    h.read
      .mockImplementationOnce(async () => ({ summary: state() }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await pay('3000');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Impossible de vérifier/);
    expect(screen.queryByRole('button', { name: /Enregistrer le paiement/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier de nouveau' }));
    await pay('3000');
    await waitFor(() => expect(h.record).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('coupure avant l envoi : la verification echoue, aucun geste ne part', async () => {
    open();
    await screen.findByLabelText('Montant');
    h.read.mockRejectedValue(new TypeError('Failed to fetch'));
    await pay('3000');
    await toasted(/Impossible de vérifier/);
    expect(h.record).not.toHaveBeenCalled();
  });

  it('remboursement : meme regle, reponse perdue puis deja enregistre', async () => {
    ledger = [row(9000)];
    h.refund.mockImplementationOnce(async (_t, _o, amount: number, _m, key: string) => {
      ledger.push({ ...row(amount, key), status: 'refunded' });
      throw new TypeError('Failed to fetch');
    });
    open();
    fireEvent.change(await screen.findByLabelText('Montant à rembourser'), {
      target: { value: '1000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Rembourser/ }));
    await toasted(/Déjà enregistré/);
    expect(h.refund).toHaveBeenCalledTimes(1);
  });

  it('reseau muet a l ouverture : le dit, puis propose de verifier de nouveau', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const client = makeQueryClient();
      client.setQueryData(['paymentSummary', 't', 'o1'], state(), { updatedAt: Date.now() - 1000 });
      h.read.mockImplementation(() => new Promise(() => {}));
      open(client);
      expect(screen.getByRole('status')).toHaveTextContent(/Vérification/);
      await vi.advanceTimersByTimeAsync(20_500);
      expect(await screen.findByRole('alert')).toHaveTextContent(/Impossible de vérifier/);
      expect(screen.queryByLabelText('Montant')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('remboursement avec code : la note change pendant la saisie du code, rien ne part', async () => {
    ledger = [row(9000)];
    h.mode = 'code';
    h.askOverride.mockImplementationOnce(async () => {
      ledger.push({ ...row(5000), status: 'refunded' });
      return 'autorisation';
    });
    open();
    fireEvent.change(await screen.findByLabelText('Montant à rembourser'), {
      target: { value: '1000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Rembourser/ }));
    await toasted(/ont changé/);
    expect(h.askOverride).toHaveBeenCalledTimes(1);
    expect(h.refund).not.toHaveBeenCalled();
  });
});

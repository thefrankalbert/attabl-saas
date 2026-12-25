// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, within, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import messages from '@/messages/fr-FR.json';
import type { PaymentSummary } from '@/services/payment.service';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import OrderPaymentPanel from '../OrderPaymentPanel';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';

const summary: PaymentSummary = {
  orderId: 'o1',
  due: 10000,
  completed: 4000,
  refunded: 0,
  net: 4000,
  paymentStatus: 'partial',
  tenders: [
    {
      id: 't1',
      amount: 4000,
      method: 'cash',
      status: 'completed',
      reference: null,
      cashTendered: null,
      clientRequestId: null,
      createdBy: null,
      createdAt: '2026-11-09T10:00:00Z',
    },
    {
      id: 't2',
      amount: 0,
      method: 'wave',
      status: 'completed',
      reference: 'MP241109.1000',
      cashTendered: null,
      clientRequestId: null,
      createdBy: null,
      createdAt: '2026-11-09T10:05:00Z',
    },
  ],
};

vi.mock('@/app/actions/comp-cancel', () => ({ actionCancelComp: vi.fn() }));
vi.mock('@/app/actions/orders', () => ({
  actionGetPaymentSummary: vi.fn(async () => ({ summary })),
  actionRecordTender: vi.fn(),
  actionRefundOrder: vi.fn(),
}));
vi.mock('@/components/admin/orders/CompOrderDialog', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/OrderNotesSection', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/AttachToHouseAccount', () => ({ default: () => null }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
const { offerReceipt } = vi.hoisted(() => ({ offerReceipt: vi.fn() }));
vi.mock('@/hooks/useOfferReceipt', () => ({ useOfferReceipt: () => offerReceipt }));
// Lot 3 : le dialogue du code d'un responsable (teste a part).
const { mockAskOverride } = vi.hoisted(() => ({ mockAskOverride: vi.fn() }));
vi.mock('@/components/admin/useManagerOverride', () => ({
  useManagerOverride: () => ({ askOverride: mockAskOverride, overrideDialog: null }),
}));

// Acteur courant: modifiable par test (poste + reglage par personne), niveaux
// toujours calcules par la vraie resolution.
const actor: { poste: Poste; overrides: PermissionMap } = { poste: 'manager', overrides: {} };

function renderPanel(methods: readonly string[] | null = null, currency: 'XAF' | 'EUR' = 'XAF') {
  // onError rethrows: a message rendered without its {amount} value (or a
  // missing key) fails the test instead of silently showing the raw key.
  const onError = (err: Error) => {
    throw err;
  };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="fr-FR" messages={messages} onError={onError}>
        <PermissionsProvider
          postes={[actor.poste]}
          levels={getEffectiveLevels({
            postes: [actor.poste],
            permission_overrides: actor.overrides,
          })}
        >
          <PaymentMethodsProvider methods={methods}>
            <OrderPaymentPanel tenantId="t" orderId="o1" currency={currency} onUpdate={() => {}} />
          </PaymentMethodsProvider>
        </PermissionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('OrderPaymentPanel', () => {
  afterEach(cleanup);

  it('un moyen deja utilise reste remboursable meme s il n est plus propose', async () => {
    const { actionRefundOrder } = await import('@/app/actions/orders');
    const refund = vi.mocked(actionRefundOrder);
    refund.mockClear();
    refund.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof actionRefundOrder>>);
    // Le dernier encaissement est en Wave ; le restaurant ne propose plus que les especes.
    renderPanel(['cash']);
    fireEvent.change(await screen.findByLabelText('Montant à rembourser'), {
      target: { value: '1000' },
    });
    // Un seul selecteur : celui du remboursement. Temoin negatif : Orange Money,
    // jamais utilise ici, n'y est pas.
    expect(screen.getByRole('radio', { name: 'Wave' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Orange Money' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Rembourser/ }));
    await waitFor(() => expect(refund).toHaveBeenCalledTimes(1));
    expect(refund.mock.calls[0][3]).toBe('wave');
  });

  it('restaurant en especes seules: pas de selecteur, cash enregistre', async () => {
    const { actionRecordTender } = await import('@/app/actions/orders');
    const record = vi.mocked(actionRecordTender);
    record.mockClear();
    record.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof actionRecordTender>>);
    renderPanel(['cash']);
    fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: '1000' } });
    expect(screen.queryByRole('radio', { name: 'Carte (terminal)' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le paiement/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record.mock.calls[0][3]).toBe('cash');
  });

  it('versement inscrit : le recu est propose ; refuse : non', async () => {
    const { actionRecordTender } = await import('@/app/actions/orders');
    const record = vi.mocked(actionRecordTender);
    type Result = Awaited<ReturnType<typeof actionRecordTender>>;
    const pay = async () => {
      fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: '1000' } });
      const button = screen.getByRole('button', { name: /Enregistrer le paiement/ });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
    };
    offerReceipt.mockClear();
    record.mockClear();
    record.mockResolvedValue({ error: 'refus' } as Result);
    renderPanel(['cash']);
    await pay();
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    record.mockResolvedValue({ success: true } as Result);
    await pay();
    await waitFor(() => expect(offerReceipt).toHaveBeenCalledTimes(1));
    expect(record).toHaveBeenCalledTimes(2);
    expect(offerReceipt.mock.calls[0]?.[1]).toBe('o1');
  });

  it('enregistre le moyen choisi (carte) et garde especes par defaut', async () => {
    const { actionRecordTender } = await import('@/app/actions/orders');
    const record = vi.mocked(actionRecordTender);
    record.mockClear();
    record.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof actionRecordTender>>);
    renderPanel();
    const amount = await screen.findByLabelText('Montant');
    fireEvent.change(amount, { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le paiement/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record.mock.calls[0][3]).toBe('cash');

    // Especes : aucune reference transmise.
    expect(record.mock.calls[0][5]).toBeUndefined();

    record.mockClear();
    fireEvent.click(screen.getAllByRole('radio', { name: 'Carte (terminal)' })[0]);
    fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '1000' } });
    // Decision du proprietaire du 2026-12-12 : la carte ne demande aucune
    // reference, aucun champ n'est affiche.
    expect(
      screen.queryByRole('textbox', { name: 'Numéro de référence de la transaction' }),
    ).toBeNull();
    const recordButton = screen.getByRole('button', { name: /Enregistrer le paiement/ });
    expect(recordButton).toBeEnabled();
    fireEvent.click(recordButton);
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record.mock.calls[0][3]).toBe('card');
    expect(record.mock.calls[0][5]).toBeUndefined();
  });

  it('somme remise inferieure au versement : bouton desactive et message, jamais ignoree en silence', async () => {
    const { actionRecordTender } = await import('@/app/actions/orders');
    const record = vi.mocked(actionRecordTender);
    record.mockClear();
    record.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof actionRecordTender>>);
    renderPanel(['cash']);
    fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: '5000' } });
    const given = screen.getByLabelText('Somme remise par le client (facultatif)');
    const recordButton = screen.getByRole('button', { name: /Enregistrer le paiement/ });

    // Negatif : 4 000 remis pour 5 000.
    fireEvent.change(given, { target: { value: '4000' } });
    expect(recordButton).toBeDisabled();
    expect(screen.getByText(messages.payment.cashTenderedTooLow)).toBeInTheDocument();
    expect(given).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(recordButton);
    expect(record).not.toHaveBeenCalled();

    // Positif de la borne : appoint exact.
    fireEvent.change(given, { target: { value: '5000' } });
    expect(recordButton).toBeEnabled();
    expect(screen.queryByText(messages.payment.cashTenderedTooLow)).toBeNull();

    // Positif : 6 000 remis, transmis en unites mineures.
    fireEvent.change(given, { target: { value: '6000' } });
    fireEvent.click(recordButton);
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record.mock.calls[0][6]).toBe(6000);
  });

  it('somme remise comparee en unites mineures : 12,50 pour 12,504 en EUR est valide, 12,49 non', async () => {
    renderPanel(['cash'], 'EUR');
    fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: '12.504' } });
    const given = screen.getByLabelText('Somme remise par le client (facultatif)');
    const recordButton = screen.getByRole('button', { name: /Enregistrer le paiement/ });

    // Positif : 12,50 et 12,504 donnent le meme montant (1250 centimes).
    fireEvent.change(given, { target: { value: '12.50' } });
    expect(recordButton).toBeEnabled();
    expect(screen.queryByText(messages.payment.cashTenderedTooLow)).toBeNull();

    // Negatif : 12,49 (1249 centimes) est bien trop bas.
    fireEvent.change(given, { target: { value: '12.49' } });
    expect(recordButton).toBeDisabled();
    expect(screen.getByText(messages.payment.cashTenderedTooLow)).toBeInTheDocument();
  });

  it('somme remise vide : facultative, le versement part sans elle', async () => {
    const { actionRecordTender } = await import('@/app/actions/orders');
    const record = vi.mocked(actionRecordTender);
    record.mockClear();
    record.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof actionRecordTender>>);
    renderPanel(['cash']);
    fireEvent.change(await screen.findByLabelText('Montant'), { target: { value: '5000' } });
    expect(screen.queryByText(messages.payment.cashTenderedTooLow)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le paiement/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record.mock.calls[0][6]).toBeUndefined();
  });

  it('affiche la reference d un versement dans l historique', async () => {
    renderPanel();
    const history = await screen.findByRole('list');
    expect(within(history).getByText('Réf. MP241109.1000')).toBeInTheDocument();
  });

  it('renders the remaining amount with its value, not the raw key', async () => {
    renderPanel();
    const line = await screen.findByText(/^Reste à payer : /);
    expect(line.textContent).toMatch(/6\D?000/);
    expect(screen.queryByText('payment.remaining')).toBeNull();
  });

  it('translates the tender method instead of showing the raw id', async () => {
    renderPanel();
    // Le libelle est lu dans l'historique, pas dans le selecteur de moyen.
    const history = await screen.findByRole('list');
    expect(within(history).getByText('Espèces')).toBeInTheDocument();
    expect(screen.queryByText('cash')).toBeNull();
  });

  it('lets the amount input shrink and the button wrap in the narrow column', async () => {
    renderPanel();
    const input = await screen.findByLabelText('Montant');
    expect(input).toHaveClass('min-w-0');
    expect(input.parentElement).toHaveClass('flex-wrap');
  });

  describe('argent selon le role', () => {
    afterEach(() => {
      actor.poste = 'manager';
      actor.overrides = {};
    });

    // Lot 3 (F.4) : le serveur encaisse le mobile money declare SEULEMENT, et
    // ne rembourse jamais. Restaurant sans mobile money : lecture seule.
    it('serveur, restaurant sans mobile money : detail en lecture seule', async () => {
      actor.poste = 'waiter';
      renderPanel(['cash', 'card']);
      expect(await screen.findByText('Espèces')).toBeInTheDocument();
      expect(screen.queryByLabelText('Montant')).toBeNull();
      expect(screen.queryByRole('button', { name: /Rembourser/ })).toBeNull();
    });

    it('serveur, mobile money active : il encaisse, sans especes ni carte proposees', async () => {
      actor.poste = 'waiter';
      renderPanel(['cash', 'card', 'wave', 'orange_money']);
      expect(await screen.findByLabelText('Montant')).toBeInTheDocument();
      expect(screen.queryByRole('radio', { name: 'Espèces' })).toBeNull();
      expect(screen.queryByRole('radio', { name: 'Carte (terminal)' })).toBeNull();
      expect(screen.getAllByRole('radio').length).toBe(2);
      expect(screen.queryByRole('button', { name: /Rembourser/ })).toBeNull();
    });

    it('montre le detail en lecture seule au chef (aucun droit d encaisser)', async () => {
      actor.poste = 'chef';
      renderPanel();
      expect(await screen.findByText('Espèces')).toBeInTheDocument();
      expect(screen.queryByLabelText('Montant')).toBeNull();
    });

    // Lot 3 : le caissier ("Rembourser" borne) voit le remboursement ; le code
    // d'un responsable est demande au moment du geste.
    it('le caissier encaisse et voit le remboursement (avec le code)', async () => {
      actor.poste = 'cashier';
      renderPanel();
      expect(await screen.findByLabelText('Montant')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Rembourser/ })).toBeInTheDocument();
    });

    it('un caissier a qui l on retire Rembourser ne voit pas le remboursement', async () => {
      actor.poste = 'cashier';
      actor.overrides = { 'orders.refund': false };
      renderPanel();
      expect(await screen.findByLabelText('Montant')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Rembourser/ })).toBeNull();
    });

    it('un caissier avec les quatre droits voit le remboursement', async () => {
      actor.poste = 'cashier';
      actor.overrides = {
        'orders.pay': true,
        'orders.refund': true,
        'orders.cancel': true,
        'orders.discount': true,
      };
      renderPanel();
      expect(await screen.findByRole('button', { name: /Rembourser/ })).toBeInTheDocument();
    });

    it('montre le remboursement au gerant', async () => {
      renderPanel();
      expect(await screen.findByRole('button', { name: /Rembourser/ })).toBeInTheDocument();
    });
  });
});

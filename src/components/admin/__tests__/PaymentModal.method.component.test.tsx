// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { Order } from '@/types/admin.types';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import PaymentModal from '../PaymentModal';

const submitOrder = vi.fn();
vi.mock('@/lib/offline/submit-order', () => ({
  submitOrder: (args: unknown) => submitOrder(args),
}));
vi.mock('@/contexts/SubscriptionContext', () => ({
  useSubscription: () => ({ canAccess: () => false }),
}));
vi.mock('@/components/admin/orders/CompOrderDialog', () => ({ default: () => null }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
const { offerReceipt } = vi.hoisted(() => ({ offerReceipt: vi.fn() }));
vi.mock('@/hooks/useOfferReceipt', () => ({ useOfferReceipt: () => offerReceipt }));

const order = {
  id: 'o1',
  tenant_id: 't1',
  total: 7500,
  display_currency: 'XAF',
} as unknown as Order;

function tree(methods: readonly string[] | null, onSuccess = vi.fn()) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <PaymentMethodsProvider methods={methods}>
        <PaymentModal order={order} currency="XAF" onClose={() => {}} onSuccess={onSuccess} />
      </PaymentMethodsProvider>
    </NextIntlClientProvider>
  );
}

function renderModal(methods: readonly string[] | null = null) {
  return render(tree(methods));
}

const sentMethod = () => (submitOrder.mock.calls[0][0] as { body: { method: string } }).body.method;
const sentReference = () =>
  (submitOrder.mock.calls[0][0] as { body: { reference?: string } }).body.reference;
const referenceField = () =>
  screen.getByRole('textbox', { name: 'Numéro de référence de la transaction' });

describe('PaymentModal - moyen de paiement', () => {
  beforeEach(() => {
    submitOrder.mockReset();
    submitOrder.mockResolvedValue({ status: 'sent', data: { paid: true } });
  });
  afterEach(cleanup);

  // Decision du proprietaire du 2026-12-12 : la carte ne demande aucune
  // reference saisie a la main (le service carte sera connecte).
  it('envoie "card" sans champ ni reference, sans saisie de montant', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('radio', { name: 'Carte (terminal)' }));
    expect(
      screen.queryByRole('textbox', { name: 'Numéro de référence de la transaction' }),
    ).toBeNull();
    const validate = screen.getByRole('button', { name: /Valider/ });
    expect(validate).toBeEnabled();
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('card');
    expect(sentReference()).toBeUndefined();
  });

  it('changer de portefeuille vide la reference : une reference Wave ne part pas avec Orange', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('radio', { name: 'Wave' }));
    fireEvent.change(referenceField(), { target: { value: 'WAVE-2412' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Orange Money' }));
    expect(referenceField()).toHaveValue('');
    expect(screen.getByRole('button', { name: /Valider/ })).toBeDisabled();
  });

  it('Moov Money: reference au mauvais format signalee, encaissement bloque', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('radio', { name: 'Moov Money' }));
    const validate = screen.getByRole('button', { name: /Valider/ });
    expect(
      screen.getByText('Entrez le numéro de référence reçu sur le téléphone.'),
    ).toBeInTheDocument();
    fireEvent.change(referenceField(), { target: { value: 'AB' } });
    expect(
      screen.getByText('4 à 64 caractères : lettres, chiffres et - _ / .'),
    ).toBeInTheDocument();
    expect(referenceField()).toHaveAttribute('aria-invalid', 'true');
    expect(validate).toBeDisabled();
    fireEvent.change(referenceField(), { target: { value: 'MOOV.2412/05' } });
    expect(validate).toBeEnabled();
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('moov_money');
    expect(sentReference()).toBe('MOOV.2412/05');
  });

  it('especes: aucun champ de reference, aucune reference envoyee', async () => {
    renderModal();
    await screen.findByRole('button', { name: /Valider/ });
    expect(
      screen.queryByRole('textbox', { name: 'Numéro de référence de la transaction' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Montant exact/ }));
    fireEvent.click(screen.getByRole('button', { name: /Valider/ }));
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentReference()).toBeUndefined();
  });

  it('mobile money seul: aucun portefeuille pre-selectionne, le caissier choisit', async () => {
    renderModal(['wave', 'orange_money']);
    const validate = await screen.findByRole('button', { name: /Valider/ });
    expect(screen.getByRole('radio', { name: 'Wave' })).toHaveAttribute('data-state', 'off');
    expect(screen.getByRole('radio', { name: 'Orange Money' })).toHaveAttribute(
      'data-state',
      'off',
    );
    expect(screen.getByText(/Choisissez le moyen de paiement/)).toBeInTheDocument();
    expect(validate).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Orange Money' }));
    fireEvent.change(referenceField(), { target: { value: 'MP241205.1730' } });
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('orange_money');
    expect(sentReference()).toBe('MP241205.1730');
  });

  // Temoin negatif: sans toucher au selecteur, le moyen reste especes, et la
  // validation exige toujours le montant recu.
  it('par defaut: especes, validation bloquee tant que le montant recu manque', async () => {
    renderModal();
    const validate = await screen.findByRole('button', { name: /Valider/ });
    expect(screen.getByRole('radio', { name: 'Carte (terminal)' })).toHaveAttribute(
      'data-state',
      'off',
    );
    expect(validate).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Montant exact/ }));
    expect(validate).toBeEnabled();
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('cash');
  });

  // Reglage du restaurant: especes seules -> pas de selecteur, "cash" envoye.
  it('restaurant en especes seules: selecteur absent et cash envoye', async () => {
    renderModal(['cash']);
    const validate = await screen.findByRole('button', { name: /Valider/ });
    expect(screen.queryByRole('radio', { name: 'Carte (terminal)' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Montant exact/ }));
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('cash');
  });

  it('restaurant en carte seule: rien de pre-selectionne, pave numerique masque', async () => {
    renderModal(['card']);
    const validate = await screen.findByRole('button', { name: /Valider/ });
    expect(screen.queryByRole('button', { name: /Montant exact/ })).toBeNull();
    expect(validate).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Carte (terminal)' }));
    expect(validate).toBeEnabled();
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('card');
    await waitFor(() => expect(offerReceipt).toHaveBeenCalledWith('t1', 'o1'));
  });

  it('un reglage qui arrive apres le montage ecarte la carte deja choisie', async () => {
    const { rerender } = renderModal(null);
    fireEvent.click(await screen.findByRole('radio', { name: 'Carte (terminal)' }));
    expect(screen.queryByRole('button', { name: /Montant exact/ })).toBeNull();
    rerender(tree(['cash']));
    // La carte n'est plus proposee: retour aux especes, pave de nouveau affiche.
    expect(await screen.findByRole('button', { name: /Montant exact/ })).toBeInTheDocument();
    const validate = screen.getByRole('button', { name: /Valider/ });
    expect(validate).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Montant exact/ }));
    fireEvent.click(validate);
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    expect(sentMethod()).toBe('cash');
  });
});

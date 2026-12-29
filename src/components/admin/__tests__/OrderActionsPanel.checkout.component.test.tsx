// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { Order } from '@/types/admin.types';
import { OrderActionsPanel } from '../order-details/OrderActionsPanel';

vi.mock('../OrderPaymentPanel', () => ({ default: () => null }));
// Le bouton d'annulation de la fiche appelle une action serveur: simulee ici.
vi.mock('@/app/actions/orders', () => ({ actionUpdateOrderStatus: vi.fn() }));
// Lot 3 : le bouton d'annulation lit les droits du membre (ici le gerant).
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    levels: {
      'orders.pay': 'full',
      'orders.cancel': 'full',
      'orders.refund': 'full',
      'orders.discount': 'full',
    },
    can: () => true,
  }),
}));
vi.mock('@/components/admin/useManagerOverride', () => ({
  useManagerOverride: () => ({ askOverride: vi.fn(), overrideDialog: null }),
}));

type Overrides = Partial<Pick<Order, 'status' | 'payment_status'>>;

function renderPanel(overrides: Overrides, isComp = false) {
  const order = { id: 'o1', tenant_id: 't1', status: 'ready', ...overrides } as unknown as Order;
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <OrderActionsPanel
        order={order}
        loading={false}
        isComp={isComp}
        canPay
        canComp={false}
        canSetStatus={() => true}
        currency="XAF"
        onUpdate={() => {}}
        onStatusUpdate={() => {}}
        onShowPayment={() => {}}
        onPrintKitchen={() => {}}
        onPrintReceipt={() => {}}
        onPrintInvoice={() => {}}
      />
    </NextIntlClientProvider>,
  );
}

const checkout = () => screen.queryByRole('button', { name: /Encaisser/ });

describe('OrderActionsPanel - bouton Encaisser', () => {
  afterEach(cleanup);

  it('reste visible pour une commande servie mais impayee', () => {
    renderPanel({ status: 'delivered', payment_status: 'pending' });
    expect(checkout()).toBeInTheDocument();
    // Les boutons de statut restent masques une fois servie.
    expect(screen.queryByRole('button', { name: /En préparation/ })).toBeNull();
  });

  // Temoins negatifs: la ou il n'y a plus rien a encaisser, pas de bouton.
  it('absent pour une commande servie et deja payee', () => {
    renderPanel({ status: 'delivered', payment_status: 'paid' });
    expect(checkout()).toBeNull();
  });

  it('absent pour une commande annulee', () => {
    renderPanel({ status: 'cancelled', payment_status: 'pending' });
    expect(checkout()).toBeNull();
  });

  it('absent pour une commande offerte', () => {
    renderPanel({ status: 'delivered', payment_status: 'comp' }, true);
    expect(checkout()).toBeNull();
  });

  it('absent pour une commande payee en partie: on solde dans le registre', () => {
    renderPanel({ status: 'ready', payment_status: 'partial' });
    expect(checkout()).toBeNull();
  });

  // Un caissier garde "Marquer servie" quand le bouton rapide n'a rien a encaisser.
  it.each(['paid', 'partial', 'refunded'] as const)(
    'offre Marquer servie au caissier pour une commande prete et %s',
    (payment_status) => {
      renderPanel({ status: 'ready', payment_status });
      expect(screen.getByRole('button', { name: /Servie/i })).toBeInTheDocument();
    },
  );

  it('ne double pas Marquer servie quand Encaisser est offert (impayee)', () => {
    renderPanel({ status: 'ready', payment_status: 'pending' });
    expect(screen.queryByRole('button', { name: /Servie/i })).toBeNull();
  });

  it('present pour une commande prete et impayee', () => {
    renderPanel({ status: 'ready', payment_status: 'pending' });
    expect(checkout()).toBeInTheDocument();
    // Temoin positif du selecteur de statut utilise plus haut.
    expect(screen.getByRole('button', { name: /En préparation/ })).toBeInTheDocument();
  });
});

describe('OrderActionsPanel - recu et facture', () => {
  afterEach(cleanup);
  const proofs = () =>
    [/Reçu client/, /Facture A4/].map((name) => screen.getByRole('button', { name }));

  // Annulee ou remboursee en entier : il n'y a plus rien a facturer.
  it.each([
    ['cancelled', 'paid'],
    ['cancelled', 'refunded'],
    ['delivered', 'refunded'],
    ['pending', 'refunded'],
  ] as const)('commande %s et %s : le recu seul, pas de facture', (status, payment_status) => {
    renderPanel({ status, payment_status });
    const [receipt, invoice] = proofs();
    expect(receipt).toBeEnabled();
    expect(invoice).toBeDisabled();
  });

  it.each([
    ['pending', 'paid'],
    ['preparing', 'paid'],
    ['delivered', 'paid'],
  ] as const)('commande %s et %s : les deux sont imprimables', (status, payment_status) => {
    renderPanel({ status, payment_status });
    proofs().forEach((b) => expect(b).toBeEnabled());
  });

  it('acompte en cuisine : le recu seul, la facture tairait le reste a payer', () => {
    renderPanel({ status: 'preparing', payment_status: 'partial' });
    const [receipt, invoice] = proofs();
    expect(receipt).toBeEnabled();
    expect(invoice).toBeDisabled();
  });

  it('commande offerte en cuisine : aucun argent inscrit, rien a imprimer', () => {
    renderPanel({ status: 'preparing', payment_status: 'comp' }, true);
    proofs().forEach((b) => expect(b).toBeDisabled());
  });

  it('rien de paye et pas prete : les deux restent fermes', () => {
    renderPanel({ status: 'preparing', payment_status: 'pending' });
    proofs().forEach((b) => expect(b).toBeDisabled());
  });

  it('prete mais impayee : imprimables, comme avant', () => {
    renderPanel({ status: 'ready', payment_status: 'pending' });
    proofs().forEach((b) => expect(b).toBeEnabled());
  });
});

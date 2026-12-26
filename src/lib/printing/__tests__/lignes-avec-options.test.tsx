// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { generateReceiptHTML } from '../receipt-html';
import { generateInvoiceHTML } from '../invoice-html';
import { OrderItemsList } from '@/components/admin/order-details/OrderItemsList';
import { minorOrderAmounts } from '@/services/order/minor-order-amounts';
import type { Order, Tenant } from '@/types/admin.types';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
afterEach(cleanup);

// La ligne oubliait l'option payante : 2 plats a 2 000 avec un supplement de 500
// s'ecrivaient 4 000 au-dessus d'un sous-total de 5 000.
const commande = (currency: string, price: number, option: number, subtotal: number) => ({
  order: {
    id: 'o1',
    tenant_id: 't1',
    created_at: '2026-12-25T10:00:00Z',
    order_number: 'CMD-1',
    subtotal,
    total: subtotal,
    items: [
      {
        id: 'l1',
        name: 'Poulet',
        quantity: 2,
        price,
        modifiers: [{ name: 'Alloco', price: option }],
      },
    ],
  } as unknown as Order,
  tenant: { name: 'Chez Test', slug: 'test', currency } as Tenant,
});
const texte = (html: string) =>
  html
    .slice(html.indexOf('</style>'))
    .replace(/<[^>]+>/g, '|')
    .replace(/\s+/g, ' ');

describe('montant d une ligne avec option payante', () => {
  it.each([
    ['XOF', 2000, 500, 5000, '2 500', '5 000', '4 000'],
    ['EUR', 1250, 1.5, 2800, '14,00', '28,00', '25,00'],
  ])('%s : recu et facture', (devise, prix, option, sousTotal, unitaire, ligne, faux) => {
    const { order, tenant } = commande(devise, prix, option, sousTotal);
    const recu = texte(generateReceiptHTML(order, tenant));
    const facture = texte(generateInvoiceHTML(order, tenant));
    for (const doc of [recu, facture]) {
      expect(doc.split(ligne).length - 1).toBeGreaterThanOrEqual(3); // ligne, sous-total, total
      expect(doc).not.toContain(faux);
    }
    expect(facture).toContain(unitaire);
  });

  it.each([
    [1, 0, '2 000'],
    [2, 0, '4 000'],
    [1, 500, '2 500'],
    [2, 500, '5 000'],
  ])('quantite %i, option %i : la ligne egale le sous-total', (quantity, option, attendu) => {
    const items = [
      { price_at_order: 2000, quantity, modifiers: option ? [{ price: option }] : [] },
    ];
    const { subtotal } = minorOrderAmounts(items, {}, 'XOF');
    const { order, tenant } = commande('XOF', 2000, option, subtotal);
    const ligne = order.items![0]!;
    ligne.quantity = quantity;
    if (!option) ligne.modifiers = [];
    for (const doc of [generateReceiptHTML(order, tenant), generateInvoiceHTML(order, tenant)]) {
      expect(texte(doc).split(`|${attendu}`).length - 1).toBeGreaterThanOrEqual(3);
      expect(texte(doc).includes("dont Alloco : 500 l'unité")).toBe(option > 0);
    }
  });

  it('fiche de la commande', () => {
    const { order } = commande('XOF', 2000, 500, 5000);
    render(
      <OrderItemsList
        order={order}
        itemCount={2}
        hasBreakdown={false}
        displayTotal={5000}
        tipAmount={0}
        currency="XOF"
        fmt={(n) => `m${n}`}
        fmtMajor={(n) => `M${n}`}
      />,
    );
    expect(screen.getByText('m5000', { selector: 'p' })).toBeTruthy();
    expect(screen.queryByText('m4000')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { buildBillingPdf, type BillingPdfLabels, type BillingTableResponse } from '../export-pdf';

const labels: BillingPdfLabels = {
  title: 'Mes commandes',
  generatedOn: 'Généré le 12/12/2026 11:40',
  count: '2 lignes',
  truncated: 'Export tronqué',
  footer: 'Généré avec ATTABL',
  totalLabel: 'Total',
  yes: 'Oui',
  no: 'Non',
  columns: {
    order: 'Commande',
    date: 'Date',
    status: 'Statut',
    payment: 'Paiement',
    method: 'Moyen de paiement',
    subtotal: 'Sous-total',
    tip: 'Pourboire',
    total: 'Total',
    item: 'Article',
    category: 'Catégorie',
    description: 'Description',
    price: 'Prix',
    available: 'Disponible',
  },
  status: (v) => (v === 'delivered' ? 'Livré' : v),
  payment: (v) => (v === 'paid' ? 'Payé' : v),
  method: (v) => (v === 'cash' ? 'Espèces' : v),
};

const response = (rows: string[][], truncated = false): BillingTableResponse => ({
  rows,
  truncated,
  currency: 'XOF',
  restaurantName: 'Chez Mariam',
  basename: 'mariam-commandes',
});

const orders = [
  ['CMD-1', '2026-12-01T10:22:33Z', 'delivered', 'paid', 'cash', '5000', '500', '5500'],
  ['CMD-2', '2026-12-02T11:00:00Z', 'pending', '', '', '1250', '0', '1250'],
];

describe('buildBillingPdf', () => {
  it('commandes: paysage, une ligne par commande, montants en FCFA, statuts traduits', async () => {
    const { doc, filename } = await buildBillingPdf('orders', response(orders), labels, 'fr-FR');
    const out = doc.output();
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(297);
    for (const s of [
      'Mes commandes',
      'Chez Mariam',
      '2 lignes',
      'Sous-total',
      'Moyen de paiement',
      'CMD-1',
      'CMD-2',
      'Pay',
      'Esp',
      '5 500 FCFA',
      '1 250 FCFA',
      // ligne Total: 5500 + 1250, 5000 + 1250, 500 + 0
      '6 750 FCFA',
      '6 250 FCFA',
      '500 FCFA',
      'ATTABL',
    ]) {
      expect(out).toContain(s);
    }
    expect(out).not.toContain('Export tronqu');
    expect(filename).toMatch(/^mariam-commandes-\d{8}\.pdf$/);
  });

  it('carte: portrait, prix en FCFA, disponibilite Oui/Non, mention de troncature', async () => {
    const menu = [
      ['Poulet braisé', 'Plats', 'Avec attiéké', '3500', 'oui'],
      ['Bissap', '', '', '1000', 'non'],
    ];
    const { doc } = await buildBillingPdf('menu', response(menu, true), labels, 'fr-FR');
    const out = doc.output();
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(210);
    for (const s of ['Poulet', '3 500 FCFA', '1 000 FCFA', 'Oui', 'Non', 'Export tronqu']) {
      expect(out).toContain(s);
    }
  });
});

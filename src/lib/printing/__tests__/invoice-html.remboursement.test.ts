import { describe, it, expect } from 'vitest';
import { generateInvoiceHTML } from '../invoice-html';
import { generateReceiptHTML } from '../receipt-html';
import { summarize } from '@/services/payment.calc';
import type { Order, Tenant } from '@/types/admin.types';
import type { PaymentSummary, PaymentTender } from '@/services/payment.types';

// Une note payee puis remboursee en partie reste `paid` (constat M5) : la facture
// doit ecrire le remboursement et le net, avec les montants du recu.

const tenant = { name: 'Chez Test', slug: 'chez-test', currency: 'XAF' } as Tenant;
const commande = (status: string): Order =>
  ({
    id: 'o1',
    tenant_id: 't1',
    created_at: '2026-12-28T10:00:00Z',
    order_number: 'ORD-1',
    status,
    payment_status: 'paid',
    payment_method: 'cash',
    subtotal: 8000,
    total: 8000,
    tip_amount: 500,
    items: [{ id: 'i1', name: 'Poulet', quantity: 2, price: 4000 }],
  }) as unknown as Order;

const registre = (...rembourses: number[]): PaymentSummary => {
  const ligne = (id: string, amount: number, status: PaymentTender['status']): PaymentTender => ({
    id,
    amount,
    method: 'cash',
    status,
    reference: null,
    cashTendered: null,
    clientRequestId: null,
    createdBy: null,
    createdAt: `2026-12-28T10:0${id}:00Z`,
  });
  return summarize(
    {
      id: 'o1',
      total: 8000,
      tip_amount: 500,
      display_currency: 'XAF',
      payment_status: 'paid',
      paid_at: '2026-12-28T10:00:00Z',
      session_id: null,
      status: 'delivered',
    },
    [
      ligne('0', 8500, 'completed'),
      ...rembourses.map((montant, i) => ligne(String(i + 1), montant, 'refunded')),
    ],
  );
};

const texte = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
const montant = (n: number): string => n.toLocaleString('fr-FR').replace(/\s/g, ' ');

describe('facture A4 : remboursement partiel', () => {
  it.each(['preparing', 'delivered'])('commande %s : rembourse et net, comme le recu', (status) => {
    const resume = registre(1500, 500);
    const facture = texte(generateInvoiceHTML(commande(status), tenant, undefined, resume));
    const recu = texte(generateReceiptHTML(commande(status), tenant, resume));

    expect(facture).toContain(`Total ${montant(8500)}`);
    expect(facture).toContain(`Remboursement -${montant(2000)}`);
    expect(facture).toContain(`Net payé ${montant(6500)}`);
    // Le recu detaille chaque remboursement ; leur somme et le net sont ceux de la facture.
    expect(recu).toContain(`-${montant(1500)}`);
    expect(recu).toContain(`-${montant(500)}`);
    expect(recu).toContain(`Net payé ${montant(6500)}`);
  });

  it('temoin : sans remboursement, ni ligne ni montant ajoute', () => {
    const facture = texte(
      generateInvoiceHTML(commande('delivered'), tenant, undefined, registre()),
    );
    expect(facture).toContain(`Total ${montant(8500)}`);
    expect(facture).not.toMatch(/Remboursement|Net payé/);
  });
});

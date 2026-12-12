import { describe, it, expect } from 'vitest';
import { generateReceiptHTML } from '../receipt-html';
import type { Order, Tenant } from '@/types/admin.types';
import type { PaymentTender } from '@/services/payment.types';

const order = {
  id: 'o1',
  tenant_id: 't1',
  created_at: '2026-12-12T10:00:00Z',
  order_number: 'ORD-008',
  total: 8500,
  payment_method: 'mobile_money',
  items: [],
} as unknown as Order;
const tenant = { name: 'Chez Test', slug: 'testenc', currency: 'XAF' } as Tenant;

const tender = (over: Partial<PaymentTender>): PaymentTender => ({
  id: 'x',
  amount: 1000,
  method: 'cash',
  status: 'completed',
  reference: null,
  createdBy: null,
  createdAt: '2026-12-12T10:00:00Z',
  ...over,
});

const texte = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('generateReceiptHTML: versements du registre', () => {
  // Registre realiste: trois encaissements, puis un remboursement partiel d'especes.
  const tenders = [
    tender({ id: 'a', method: 'cash', amount: 3000, createdAt: '2026-12-12T10:01:00Z' }),
    tender({ id: 'b', method: 'card', amount: 2500, createdAt: '2026-12-12T10:02:00Z' }),
    tender({
      id: 'c',
      method: 'wave',
      amount: 3000,
      reference: 'T_ABCD1234',
      createdAt: '2026-12-12T10:03:00Z',
    }),
    tender({
      id: 'd',
      method: 'cash',
      amount: 1000,
      status: 'refunded',
      createdAt: '2026-12-12T10:04:00Z',
    }),
  ];
  const partial = { ...order, payment_status: 'partial' } as Order;
  const html = generateReceiptHTML(partial, tenant, tenders);
  const t = texte(html);

  it('liste chaque moyen, dans l ordre, avec ses montants', () => {
    expect(t).toMatch(/Espèces 3 000/);
    expect(t).toMatch(/Carte bancaire 2 500/);
    expect(t).toMatch(/Wave 3 000/);
    expect(t.indexOf('Espèces')).toBeLessThan(t.indexOf('Carte bancaire'));
    expect(t.indexOf('Carte bancaire')).toBeLessThan(t.indexOf('Wave'));
  });
  it('affiche la reference mobile money', () => {
    expect(t).toContain('Réf. T_ABCD1234');
  });
  it('affiche le remboursement en negatif, non barre', () => {
    expect(t).toMatch(/Remboursement \(Espèces\) -1 000/);
    expect(html).not.toContain('line-through');
  });
  it('calcule le net paye (8500 - 1000) et le reste a payer (8500 - 7500)', () => {
    expect(t).toMatch(/Net payé 7 500/);
    expect(t).toMatch(/Reste à payer 1 000/);
  });
  it('apres remboursement total: net 0, pas de reste a payer', () => {
    const full = [
      tender({ id: 'a', method: 'cash', amount: 3000, createdAt: '2026-12-12T10:01:00Z' }),
      tender({
        id: 'b',
        method: 'cash',
        amount: 3000,
        status: 'refunded',
        createdAt: '2026-12-12T10:02:00Z',
      }),
    ];
    const r = texte(
      generateReceiptHTML({ ...order, payment_status: 'refunded' } as Order, tenant, full),
    );
    expect(r).toMatch(/Net payé 0/);
    expect(r).not.toContain('Reste à payer');
  });
  it('note payee en partie sans remboursement: reste a payer, pas de net', () => {
    const r = texte(
      generateReceiptHTML(partial, tenant, [tender({ id: 'a', method: 'cash', amount: 3000 })]),
    );
    expect(r).toMatch(/Reste à payer 5 500/);
    expect(r).not.toContain('Net payé');
  });
  it('sans registre, garde le badge du dernier moyen', () => {
    expect(generateReceiptHTML(order, tenant)).toContain('r-pay__badge');
  });
});

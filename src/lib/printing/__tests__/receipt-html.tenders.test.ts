import { describe, it, expect } from 'vitest';
import { generateReceiptHTML } from '../receipt-html';
import type { Order, Tenant } from '@/types/admin.types';
import type { PaymentSummary, PaymentTender } from '@/services/payment.types';
import type { PaymentStatus } from '@/types/admin.types';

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

const summary = (
  tenders: PaymentTender[],
  due: number,
  paymentStatus: PaymentStatus,
): Pick<PaymentSummary, 'tenders' | 'due' | 'paymentStatus'> => ({ tenders, due, paymentStatus });

describe('generateReceiptHTML: versements du registre', () => {
  // Registre realiste: trois encaissements (note soldee), puis remboursement partiel d'especes.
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
  // Un remboursement repasse la note en "partial" dans la base.
  const html = generateReceiptHTML(order, tenant, summary(tenders, 8500, 'partial'));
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
  it('affiche le remboursement en negatif, non barre, avec le net paye', () => {
    expect(t).toMatch(/Remboursement \(Espèces\) -1 000/);
    expect(html).not.toContain('line-through');
    expect(t).toMatch(/Net payé 7 500/);
  });
  it('un remboursement ne cree jamais de reste a payer', () => {
    expect(t).not.toContain('Reste à payer');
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
    const r = texte(generateReceiptHTML(order, tenant, summary(full, 3000, 'refunded')));
    expect(r).toMatch(/Net payé 0/);
    expect(r).not.toContain('Reste à payer');
  });
  it('note payee en partie sans remboursement: reste a payer, pas de net', () => {
    const r = texte(
      generateReceiptHTML(
        order,
        tenant,
        summary([tender({ id: 'a', method: 'cash', amount: 3000 })], 8500, 'partial'),
      ),
    );
    expect(r).toMatch(/Reste à payer 5 500/);
    expect(r).not.toContain('Net payé');
  });
  it('sans registre, garde le badge du dernier moyen', () => {
    expect(generateReceiptHTML(order, tenant)).toContain('r-pay__badge');
  });
});

describe('generateReceiptHTML: pourboire (commande 8 000 + 500)', () => {
  const avecPourboire = { ...order, total: 8000, tip_amount: 500 } as Order;
  const cash = (amount: number) => [tender({ id: 'a', method: 'cash', amount })];

  it('8 000 encaisses sur 8 500 dus: total 8 500, reste 500', () => {
    const r = texte(
      generateReceiptHTML(avecPourboire, tenant, summary(cash(8000), 8500, 'partial')),
    );
    expect(r).toMatch(/Total 8 500/);
    expect(r).toMatch(/Pourboire \+500/);
    expect(r).toMatch(/Reste à payer 500/);
  });
  it('soldee a 8 500: total coherent avec les versements, pas de reste', () => {
    const r = texte(generateReceiptHTML(avecPourboire, tenant, summary(cash(8500), 8500, 'paid')));
    expect(r).toMatch(/Total 8 500/);
    expect(r).toMatch(/Espèces 8 500/);
    expect(r).not.toContain('Reste à payer');
  });
  it('temoin negatif: sans tip_amount sur la commande, le total est faux (8 000)', () => {
    const r = texte(
      generateReceiptHTML(
        { ...order, total: 8000 } as Order,
        tenant,
        summary(cash(8500), 8500, 'paid'),
      ),
    );
    expect(r).toMatch(/Total 8 000/);
  });
});

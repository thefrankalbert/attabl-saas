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

describe('generateReceiptHTML: versements du registre', () => {
  const tenders = [
    tender({
      id: 'c',
      method: 'wave',
      amount: 3000,
      reference: 'T_ABCD1234',
      createdAt: '2026-12-12T10:03:00Z',
    }),
    tender({
      id: 'a',
      method: 'cash',
      amount: 3000,
      createdAt: '2026-12-12T10:01:00Z',
      status: 'refunded',
    }),
    tender({ id: 'b', method: 'card', amount: 2500, createdAt: '2026-12-12T10:02:00Z' }),
  ];
  const html = generateReceiptHTML(order, tenant, tenders);

  it('liste chaque moyen, pas seulement le dernier', () => {
    expect(html).toContain('Especes');
    expect(html).toContain('Carte bancaire');
    expect(html).toContain('Wave');
  });
  it('respecte l ordre chronologique', () => {
    expect(html.indexOf('Especes')).toBeLessThan(html.indexOf('Carte bancaire'));
    expect(html.indexOf('Carte bancaire')).toBeLessThan(html.indexOf('Wave'));
  });
  it('affiche la reference mobile money et marque le rembourse', () => {
    expect(html).toContain('Ref. T_ABCD1234');
    expect(html).toContain('(rembourse)');
  });
  it('sans registre, garde le badge du dernier moyen', () => {
    expect(generateReceiptHTML(order, tenant)).toContain('r-pay__badge');
  });
});

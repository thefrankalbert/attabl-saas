import { describe, it, expect } from 'vitest';
import { receiptTenantFields, toAdminOrder } from './order-page-props';
import type { Tenant } from '@/types/admin.types';

const tenant = {
  name: 'Chez Awa',
  slug: 'awa',
  address: 'Rue 12',
  phone: '+235 66 00 00 00',
  logo_url: 'https://x/logo.png',
  primary_color: '#111111',
  subscription_plan: 'pro',
  trial_ends_at: '2027-01-01',
  screen_lock_mode: 'pin',
} as unknown as Tenant;

const row = {
  id: 'o1',
  tenant_id: 't1',
  order_number: 'CMD-1',
  table_number: null,
  status: 'ready',
  total: '8000',
  created_at: '2026-12-12T10:00:00Z',
  server_id: null,
  service_type: 'takeaway',
  payment_status: 'partial',
  payment_method: 'cash',
  customer_name: null,
  customer_phone: null,
  notes: null,
  subtotal: null,
  tax_amount: null,
  service_charge_amount: null,
  discount_amount: null,
  tip_amount: 500,
  order_items: [],
};

describe('receiptTenantFields', () => {
  it('ne garde que les 6 champs lus par le recu', () => {
    const out = receiptTenantFields(tenant);
    expect(Object.keys(out).sort()).toEqual(
      ['address', 'logo_url', 'name', 'phone', 'primary_color', 'slug'].sort(),
    );
  });
  it('temoin negatif: aucune donnee d abonnement ni de verrouillage', () => {
    const out = receiptTenantFields(tenant) as Record<string, unknown>;
    expect(out.subscription_plan).toBeUndefined();
    expect(out.trial_ends_at).toBeUndefined();
    expect(out.screen_lock_mode).toBeUndefined();
  });
});

describe('toAdminOrder', () => {
  it('transmet le pourboire', () => {
    expect(toAdminOrder(row).tip_amount).toBe(500);
    expect(toAdminOrder(row).total).toBe(8000);
  });
  it('temoin negatif: pas de pourboire en base vaut 0, pas undefined', () => {
    expect(toAdminOrder({ ...row, tip_amount: null }).tip_amount).toBe(0);
  });
});

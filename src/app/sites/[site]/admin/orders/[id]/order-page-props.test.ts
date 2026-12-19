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
  house_account_id: null,
  room_number: null,
  display_currency: null,
  server: null,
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
  // Banc 19/12: la fiche n'affichait jamais "Sur l'ardoise" (ni la chambre,
  // ni le serveur) car ces champs etaient lus en base puis perdus ici.
  it('transmet ardoise, chambre, devise et serveur', () => {
    const out = toAdminOrder({
      ...row,
      house_account_id: 'ha1',
      room_number: '204',
      display_currency: 'XOF',
      server: { id: 's1', full_name: 'Awa' },
    });
    expect(out.house_account_id).toBe('ha1');
    expect(out.room_number).toBe('204');
    expect(out.display_currency).toBe('XOF');
    expect(out.server?.full_name).toBe('Awa');
  });
  it('temoin negatif: rien en base donne undefined, pas de faux badge', () => {
    const out = toAdminOrder(row);
    expect(out.house_account_id).toBeUndefined();
    expect(out.room_number).toBeUndefined();
    expect(out.display_currency).toBeUndefined();
    expect(out.server).toBeUndefined();
  });
});

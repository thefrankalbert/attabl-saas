import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { createMobileMoneyRenewalService } from '../mobile-money-renewal.service';

const NOW = new Date('2026-12-12T10:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

interface Tables {
  owners?: { email: string | null }[];
  late?: unknown[];
  review?: unknown[];
  devices?: unknown[];
}

/** Faux client: chaque table rend ses lignes, les UPDATE sont enregistres. */
function fakeAdmin(due: unknown[], frozen: number, t: Tables) {
  const updates: { table: string; values: Record<string, unknown> }[] = [];
  const rpc = vi.fn(async (fn: string) =>
    fn === 'mm_renewals_due' ? { data: due, error: null } : { data: frozen, error: null },
  );
  const from = vi.fn((table: string) => {
    const filters: Record<string, unknown> = {};
    const q: Record<string, unknown> = {};
    const rows = () => {
      if (table === 'admin_users') return t.owners ?? [];
      if (table === 'subscription_mm_devices') return t.devices ?? [];
      if (table === 'subscription_mm_payments') {
        return filters.status === 'needs_review' ? (t.review ?? []) : (t.late ?? []);
      }
      return [];
    };
    for (const m of ['select', 'contains', 'is', 'lt', 'in']) q[m] = vi.fn(() => q);
    q.eq = vi.fn((col: string, val: unknown) => {
      filters[col] = val;
      return q;
    });
    q.limit = vi.fn(async () => ({ data: rows(), error: null }));
    q.maybeSingle = vi.fn(async () => ({
      data: { name: 'Le Jardin', slug: 'jardin' },
      error: null,
    }));
    q.update = vi.fn((values: Record<string, unknown>) => {
      updates.push({ table, values });
      return q;
    });
    // Lecture des telephones sans limit: la promesse se resout sur `is`.
    if (table === 'subscription_mm_devices') {
      q.is = vi.fn(async () => ({ data: rows(), error: null }));
    }
    return q;
  });
  return { client: { from, rpc } as unknown as SupabaseClient, rpc, updates };
}

const due = {
  payment_id: 'p1',
  tenant_id: 't1',
  plan: 'pro',
  billing_interval: 'monthly',
  period_end: '2026-12-15T10:00:00.000Z',
  reminder: 'd3',
};

describe('createMobileMoneyRenewalService', () => {
  const sendRenewalReminderEmail = vi.fn();
  const sendMobileMoneyAlertEmail = vi.fn();
  const deps = (alertEmail: string | null = 'alertes@attabl.com') => ({
    email: { sendRenewalReminderEmail, sendMobileMoneyAlertEmail },
    appUrl: 'https://attabl.com',
    alertEmail,
  });

  beforeEach(() => {
    sendRenewalReminderEmail.mockReset().mockResolvedValue({ success: true });
    sendMobileMoneyAlertEmail.mockReset().mockResolvedValue({ success: true });
  });

  it('rappel J-3 au proprietaire avec le montant et la page abonnement, puis memorise', async () => {
    const { client, rpc } = fakeAdmin([due], 0, { owners: [{ email: 'o@x.com' }] });
    const res = await createMobileMoneyRenewalService(client, deps()).run(NOW);
    expect(res.reminded).toBe(1);
    expect(sendRenewalReminderEmail).toHaveBeenCalledWith('o@x.com', {
      restaurantName: 'Le Jardin',
      subscriptionUrl: 'https://attabl.com/sites/jardin/admin/subscription',
      daysLeft: 3,
      periodEndLabel: '15/12/2026',
      amount: 79000,
      planLabel: expect.any(String),
    });
    // Le rappel est memorise AVEC l'echeance visee (prolongation manuelle : N9).
    expect(rpc).toHaveBeenCalledWith('mm_mark_reminded', {
      p_payment_id: 'p1',
      p_reminder: 'd3',
      p_period_end: due.period_end,
      p_now: NOW.toISOString(),
    });
  });

  it('envoi rate: rien n est memorise, le passage suivant retente (temoin negatif)', async () => {
    sendRenewalReminderEmail.mockResolvedValue({ success: false });
    const { client, rpc } = fakeAdmin([due], 0, { owners: [{ email: 'o@x.com' }] });
    const res = await createMobileMoneyRenewalService(client, deps()).run(NOW);
    expect(res.reminded).toBe(0);
    expect(rpc).not.toHaveBeenCalledWith('mm_mark_reminded', expect.anything());
  });

  it('gel a J+3 avec 72 h de patience pour un paiement declare', async () => {
    const { client, rpc } = fakeAdmin([], 2, {});
    const res = await createMobileMoneyRenewalService(client, deps()).run(NOW);
    expect(res.frozen).toBe(2);
    expect(rpc).toHaveBeenCalledWith('mm_freeze_overdue', {
      p_now: NOW.toISOString(),
      p_grace: '3 days',
      p_pending_grace: '72 hours',
      p_limit: 25,
    });
  });

  it('alerte une fois: SMS en retard, paiement a verifier, telephone muet', async () => {
    const { client, updates } = fakeAdmin([], 0, {
      late: [{ id: 'a', transaction_ref: 'CI1', tenants: { name: 'A' } }],
      review: [{ id: 'b', transaction_ref: 'CI2', tenants: { name: 'B' } }],
      devices: [
        { device_id: 'tel-1', last_ping_at: hoursAgo(7), last_sms_at: null },
        { device_id: 'tel-2', last_ping_at: hoursAgo(1), last_sms_at: null },
      ],
    });
    const res = await createMobileMoneyRenewalService(client, deps()).run(NOW);
    expect(res.alerts).toBe(3);
    const lines = sendMobileMoneyAlertEmail.mock.calls[0][1].lines as string[];
    expect(lines.join('\n')).toContain('tel-1');
    expect(lines.join('\n')).not.toContain('tel-2');
    expect(updates).toContainEqual({
      table: 'subscription_mm_payments',
      values: { alerted_at: NOW.toISOString() },
    });
    expect(updates).toContainEqual({
      table: 'subscription_mm_devices',
      values: { silent_alerted_at: NOW.toISOString() },
    });
  });

  it('rien a signaler: aucun e-mail (temoin negatif)', async () => {
    const { client } = fakeAdmin([], 0, {
      devices: [{ device_id: 'tel-2', last_ping_at: hoursAgo(1), last_sms_at: null }],
    });
    const res = await createMobileMoneyRenewalService(client, deps()).run(NOW);
    expect(res.alerts).toBe(0);
    expect(sendMobileMoneyAlertEmail).not.toHaveBeenCalled();
  });

  it('sans adresse d alerte: aucun envoi, rien ne casse', async () => {
    const { client } = fakeAdmin([], 0, {
      late: [{ id: 'a', transaction_ref: 'CI1', tenants: null }],
    });
    const res = await createMobileMoneyRenewalService(client, deps(null)).run(NOW);
    expect(res.alerts).toBe(0);
    expect(sendMobileMoneyAlertEmail).not.toHaveBeenCalled();
  });
});

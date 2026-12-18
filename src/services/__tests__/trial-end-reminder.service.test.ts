import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { send, deliveryOk } = vi.hoisted(() => ({
  send: vi.fn(),
  deliveryOk: { value: true },
}));
vi.mock('../email.service', () => ({
  isEmailDeliveryConfigured: () => deliveryOk.value,
  createEmailService: () => ({ sendTrialEndReminderEmail: send }),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { dueTrialEndReminder, sendTrialEndReminders } from '../trial-end-reminder.service';

const NOW = new Date('2026-12-01T09:00:00.000Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();

describe('dueTrialEndReminder', () => {
  it('J-7, J-3 puis J0, une seule fois chacun', () => {
    expect(dueTrialEndReminder(inDays(6.5), {}, NOW)).toEqual({
      key: 'trial_end_j7_sent',
      daysLeft: 7,
    });
    expect(dueTrialEndReminder(inDays(6.5), { trial_end_j7_sent: 'x' }, NOW)).toBeNull();
    expect(dueTrialEndReminder(inDays(2.5), { trial_end_j7_sent: 'x' }, NOW)).toEqual({
      key: 'trial_end_j3_sent',
      daysLeft: 3,
    });
    expect(dueTrialEndReminder(inDays(2.5), { trial_end_j3_sent: 'x' }, NOW)).toBeNull();
    expect(dueTrialEndReminder(inDays(0.5), { trial_end_j3_sent: 'x' }, NOW)).toEqual({
      key: 'trial_end_j0_sent',
      daysLeft: 1,
    });
    expect(dueTrialEndReminder(inDays(0.5), { trial_end_j0_sent: 'x' }, NOW)).toBeNull();
  });

  it('en retard dans une fenetre: seulement le rappel le plus proche, jamais deux mails', () => {
    expect(dueTrialEndReminder(inDays(0.5), {}, NOW)?.key).toBe('trial_end_j0_sent');
    expect(dueTrialEndReminder(inDays(2.5), { trial_end_j0_sent: 'x' }, NOW)).toBeNull();
  });

  it('les anciens rappels J-5 et J-2 comptent pour leur fenetre', () => {
    expect(dueTrialEndReminder(inDays(4.5), { trial_end_j5_sent: 'x' }, NOW)).toBeNull();
    expect(dueTrialEndReminder(inDays(1.5), { trial_end_j2_sent: 'x' }, NOW)).toBeNull();
    // Temoin negatif: l'ancien J-5 ne couvre pas la fenetre J-3.
    expect(dueTrialEndReminder(inDays(2.5), { trial_end_j5_sent: 'x' }, NOW)?.key).toBe(
      'trial_end_j3_sent',
    );
  });

  it('rien avant J-7, rien apres la fin (temoins negatifs)', () => {
    expect(dueTrialEndReminder(inDays(8), {}, NOW)).toBeNull();
    expect(dueTrialEndReminder(inDays(-0.1), {}, NOW)).toBeNull();
    expect(dueTrialEndReminder(null, {}, NOW)).toBeNull();
  });
});

function fakeDb(
  rows: unknown[],
  claim: (key: string) => boolean,
  pending: string[] = [],
  unconfirmedPlain: string[] = [],
) {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is', 'gt', 'lte', 'contains', 'not', 'order']) {
    query[m] = vi.fn(() => query);
  }
  query.limit = vi.fn(async () => ({ data: rows, error: null }));
  const rpc = vi.fn(async (_fn: string, args: { p_event_key: string }) => ({
    data: claim(args.p_event_key),
    error: null,
  }));
  // R3: `pending` = cree par la console, pas encore active (nonce, non confirme);
  // `unconfirmedPlain` = inscrit ordinaire non confirme (sans nonce).
  const getUserById = vi.fn(async (userId: string) => ({
    data: {
      user: {
        id: userId,
        email_confirmed_at:
          pending.includes(userId) || unconfirmedPlain.includes(userId)
            ? null
            : '2026-11-01T00:00:00Z',
        app_metadata: pending.includes(userId) ? { activation_nonce: 'n-1' } : {},
      },
    },
    error: null,
  }));
  const client = { from: vi.fn(() => query), rpc, auth: { admin: { getUserById } } };
  return { client: client as unknown as SupabaseClient, rpc, query, getUserById };
}

const row = (id: string, days: number, events: Record<string, string> = {}) => ({
  id,
  name: `Resto ${id}`,
  slug: id,
  trial_ends_at: inDays(days),
  currency: 'EUR',
  activation_events: events,
  owners: [{ email: `${id}@exemple.com`, user_id: `${id}-owner` }],
});

describe('sendTrialEndReminders', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue({ success: true });
    deliveryOk.value = true;
  });

  it('reserve puis envoie le bon rappel, avec le lien de la page abonnement', async () => {
    const { client, rpc } = fakeDb([row('a', 6.5), row('b', 2.5)], () => true);
    const res = await sendTrialEndReminders(client, NOW);
    expect(res).toEqual({ candidates: 2, sent: 2 });
    expect(rpc).toHaveBeenCalledWith('claim_activation_event', {
      p_tenant_id: 'a',
      p_event_key: 'trial_end_j7_sent',
    });
    expect(send).toHaveBeenCalledWith('b@exemple.com', {
      restaurantName: 'Resto b',
      subscriptionUrl: 'https://attabl.com/sites/b/admin/subscription',
      daysLeft: 3,
      payWith: 'card',
    });
  });

  it('R3: proprietaire jamais active: ni reservation ni rappel, le confirme le recoit', async () => {
    const { client, rpc, getUserById } = fakeDb([row('a', 4.5), row('b', 1.5)], () => true, [
      'a-owner',
    ]);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 2, sent: 1 });
    expect(getUserById).toHaveBeenCalledWith('a-owner');
    expect(rpc).not.toHaveBeenCalledWith(
      'claim_activation_event',
      expect.objectContaining({ p_tenant_id: 'a' }),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('b@exemple.com');
  });

  it('R3: lecture Auth en echec: ni reservation ni rappel (on n envoie pas sans savoir)', async () => {
    const { client, rpc, getUserById } = fakeDb([row('a', 4.5)], () => true);
    getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'auth indisponible' },
    } as never);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 1, sent: 0 });
    expect(rpc).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('R3 temoin: un inscrit ordinaire non confirme (sans nonce) garde son rappel', async () => {
    const { client } = fakeDb([row('a', 4.5)], () => true, [], ['a-owner']);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 1, sent: 1 });
    expect(send.mock.calls[0][0]).toBe('a@exemple.com');
  });

  it('creneau deja pris: aucun envoi (idempotence)', async () => {
    const { client } = fakeDb([row('a', 4.5)], () => false);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 1, sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('rappel deja envoye: ni reservation ni envoi', async () => {
    const { client, rpc } = fakeDb([row('a', 6.5, { trial_end_j7_sent: 'x' })], () => true);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('envoi non configure: rien lu, rien reserve', async () => {
    deliveryOk.value = false;
    const { client, rpc } = fakeDb([row('a', 4.5)], () => true);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('ne lit que les essais sans abonnement Stripe', async () => {
    const { client, query } = fakeDb([], () => true);
    await sendTrialEndReminders(client, NOW);
    expect(query.eq).toHaveBeenCalledWith('subscription_status', 'trial');
    expect(query.is).toHaveBeenCalledWith('stripe_subscription_id', null);
  });

  it('refus net du prestataire: le creneau est libere pour le passage suivant', async () => {
    send.mockResolvedValue({ success: false, error: 'invalid', refused: true });
    const { client, rpc } = fakeDb([row('a', 4.5)], () => true);
    expect(await sendTrialEndReminders(client, NOW)).toEqual({ candidates: 1, sent: 0 });
    expect(rpc).toHaveBeenCalledWith('release_activation_event', {
      p_tenant_id: 'a',
      p_event_key: 'trial_end_j7_sent',
    });
  });

  it('adresse bloquee, delai ou coupure: le creneau reste pris (temoin negatif)', async () => {
    for (const failure of [
      { success: false, error: 'ADDRESS_BLOCKED' },
      { success: false, error: 'Resend: delai depasse' },
    ]) {
      send.mockResolvedValue(failure);
      const { client, rpc } = fakeDb([row('a', 4.5)], () => true);
      await sendTrialEndReminders(client, NOW);
      expect(rpc).not.toHaveBeenCalledWith('release_activation_event', expect.anything());
    }
  });
});

describe('sendTrialEndReminders: moyen de paiement annonce', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue({ success: true });
    deliveryOk.value = true;
  });

  it('annonce Orange Money en FCFA quand le numero est configure, la carte sinon', async () => {
    vi.stubEnv('ORANGE_MONEY_SUBSCRIPTION_NUMBER', '70000000');
    const xof = { ...row('a', 6.5), currency: 'XOF' };
    const { client } = fakeDb([xof, row('b', 6.5)], () => true);
    await sendTrialEndReminders(client, NOW);
    expect(send).toHaveBeenCalledWith(
      'a@exemple.com',
      expect.objectContaining({ payWith: 'orange_money' }),
    );
    expect(send).toHaveBeenCalledWith(
      'b@exemple.com',
      expect.objectContaining({ payWith: 'card' }),
    );
    vi.unstubAllEnvs();
  });
});

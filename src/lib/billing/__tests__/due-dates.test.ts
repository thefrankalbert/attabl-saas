import { describe, expect, it } from 'vitest';
import {
  compareDueDates,
  dueDateOf,
  type DueContext,
  type DuePayment,
  type DueTenantRow,
} from '../due-dates';

const NOW = Date.parse('2026-12-29T06:00:00Z');
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const paid = (months: number): DuePayment => ({
  date: inDays(-10),
  amount: 100000,
  currency: 'XOF',
  method: 'bank_transfer',
  reference: 'VIR-1',
  months,
});
const due = (row: Partial<DueTenantRow>, context: Partial<DueContext> = {}) =>
  dueDateOf(
    {
      id: 't1',
      name: 'Resto',
      slug: 'resto',
      currency: 'XOF',
      subscription_plan: 'pro',
      subscription_status: 'active',
      billing_interval: 'monthly',
      freeze_reason: null,
      trial_ends_at: null,
      subscription_current_period_end: null,
      stripe_subscription_id: null,
      is_active: true,
      suspended_at: null,
      ...row,
    },
    {
      lastPayment: null,
      declaredPayment: false,
      keptOpen: null,
      contact: { email: null, phone: null },
      lastReminderAt: null,
      ...context,
    },
    NOW,
  );
const active = (n: number, context?: Partial<DueContext>, row: Partial<DueTenantRow> = {}) =>
  due({ subscription_current_period_end: inDays(n), ...row }, context);

describe('dueDateOf', () => {
  it.each([
    // [mois payes, jours restants, etat, urgence]
    [6, 31, 'paid', null],
    [6, 30, 'to_chase', 'notice'],
    [3, 30, 'to_chase', 'notice'],
    [12, 8, 'to_chase', 'notice'],
    [6, 7, 'to_chase', 'orange'],
    [6, 4, 'to_chase', 'orange'],
    [6, 3, 'to_chase', 'red'],
    [1, 30, 'paid', null],
    [1, 8, 'paid', null],
    [1, 7, 'to_chase', 'orange'],
    [1, 1, 'to_chase', 'red'],
    [1, -1, 'late', 'red'],
  ] as const)('%i mois payes, %i jours : %s, %s', (months, days, state, urgency) => {
    expect(active(days, { lastPayment: paid(months) })).toMatchObject({
      state,
      urgency,
      daysLeft: days,
      paidMonths: months,
    });
  });

  const trial = (n: number, row: Partial<DueTenantRow> = {}) =>
    due({ subscription_status: 'trial', trial_ends_at: inDays(n), ...row });
  const frozen = (
    freeze_reason: string | null,
    row: Partial<DueTenantRow> = {},
    context?: Partial<DueContext>,
  ) =>
    due(
      {
        subscription_status: 'frozen',
        is_active: false,
        freeze_reason,
        trial_ends_at: inDays(-3),
        subscription_current_period_end: inDays(-5),
        ...row,
      },
      context,
    );
  it.each([
    ['a jour', active(20), 'none'],
    ['periode qui finit', active(5), 'renew'],
    ['periode finie, encore ouvert', active(-1), 'renew'],
    ['periode finie, coupe', frozen('mobile_money_unpaid'), 'renew'],
    ['essai loin de la fin', trial(12), 'none'],
    ['essai qui finit', trial(3), 'keep_open'],
    ['essai fini, pas encore gele', trial(-1), 'reopen'],
    ['essai fini, gele', frozen('trial_expired'), 'reopen'],
    [
      'garde ouvert en attendant le paiement',
      due(
        { subscription_status: 'trial', trial_ends_at: inDays(9) },
        { keptOpen: { method: 'check', until: inDays(9), renewsPeriodEnd: null } },
      ),
      'renew',
    ],
    ['paiement declare', active(2, { declaredPayment: true }), 'confirm_payment'],
    // La base refuse ces deux-la : tenant_in_dispute, stripe_still_active.
    ['paiement declare, litige', frozen('dispute', {}, { declaredPayment: true }), 'none'],
    [
      'paiement declare, carte encore enregistree',
      active(2, { declaredPayment: true }, { stripe_subscription_id: 'sub_1' }),
      'none',
    ],
    [
      'paiement declare, carte impayee',
      frozen('stripe_unpaid', {}, { declaredPayment: true }),
      'confirm_payment',
    ],
    ['actif sans date', due({}), 'renew'],
    ['carte en retard', active(-5, {}, { stripe_subscription_id: 'sub_1' }), 'none'],
    ['litige', frozen('dispute'), 'none'],
    ['gel sans cause', frozen(null), 'none'],
    ['facture carte impayee', frozen('stripe_unpaid'), 'none'],
    ['suspendu', active(2, {}, { suspended_at: inDays(-1) }), 'lift_suspension'],
    [
      'suspendu, avec un paiement declare',
      active(2, { declaredPayment: true }, { suspended_at: inDays(-1) }),
      'lift_suspension',
    ],
    [
      'essai ferme sans gel (ancienne suspension)',
      trial(3, { is_active: false }),
      'lift_suspension',
    ],
  ] as const)('geste mis en avant, %s', (_nom, result, action) => {
    expect(result?.action).toBe(action);
  });

  it('par carte : jamais a relancer, en retard seulement si Stripe ne renouvelle pas', () => {
    const card = { stripe_subscription_id: 'sub_1' };
    // Une vieille periode payee a la main ne dit rien de l'abonnement par carte.
    expect(active(2, { lastPayment: paid(6) }, card)).toMatchObject({
      state: 'paid',
      urgency: null,
      paidMonths: 1,
      autoRenews: true,
    });
    expect(active(-1, {}, card)).toMatchObject({ state: 'paid' });
    expect(active(-3, {}, card)).toMatchObject({ state: 'late' });
    expect(active(20, {}, { ...card, subscription_status: 'past_due' })).toMatchObject({
      state: 'late',
    });
  });

  it('essai : loin, proche, termine, puis gele', () => {
    const trial = (n: number, row: Partial<DueTenantRow> = {}) =>
      due({ subscription_status: 'trial', trial_ends_at: inDays(n), ...row });
    expect(trial(12)).toMatchObject({ state: 'trial', urgency: null, paidMonths: null });
    expect(trial(5)).toMatchObject({ state: 'to_chase', urgency: 'orange' });
    expect(trial(-0.2)).toMatchObject({ state: 'late', daysLeft: 0 });
    expect(
      trial(-2, { subscription_status: 'frozen', freeze_reason: 'trial_expired' }),
    ).toMatchObject({ state: 'late', daysLeft: -2, freezeReason: 'trial_expired' });
  });

  it('garde ouvert : paiement attendu, tant que la date est bien celle de la prolongation', () => {
    const row = { subscription_status: 'trial', trial_ends_at: inDays(15) };
    const keptOpen = { method: 'bank_transfer', until: inDays(15), renewsPeriodEnd: null };
    expect(due(row, { keptOpen })).toMatchObject({
      state: 'awaiting_payment',
      urgency: null,
      expectedMethod: 'bank_transfer',
    });
    expect(due(row, { keptOpen: { ...keptOpen, until: inDays(9) } })).toMatchObject({
      state: 'trial',
      expectedMethod: null,
    });
    // Prolongation terminee sans paiement : plus rien d'attendu, c'est un retard.
    expect(
      due({ ...row, trial_ends_at: inDays(-1) }, { keptOpen: { ...keptOpen, until: inDays(-1) } }),
    ).toMatchObject({ state: 'late', expectedMethod: null });
  });

  it('renouvellement garde ouvert : paiement attendu jusqu a la date choisie', () => {
    const keptOpen = { method: 'bank_transfer', until: inDays(10), renewsPeriodEnd: inDays(-5) };
    expect(active(-5, { keptOpen })).toMatchObject({
      state: 'awaiting_payment',
      urgency: null,
      daysLeft: 10,
      expectedMethod: 'bank_transfer',
      action: 'renew',
    });
    // Attente finie, ou d'une periode precedente : un retard comme un autre.
    for (const autre of [{ until: inDays(-1) }, { renewsPeriodEnd: inDays(-36) }]) {
      expect(active(-5, { keptOpen: { ...keptOpen, ...autre } })).toMatchObject({
        state: 'late',
        daysLeft: -5,
        expectedMethod: null,
      });
    }
  });

  it('Orange Money declare : paiement attendu, meme gele', () => {
    expect(active(-4, { declaredPayment: true }, { subscription_status: 'frozen' })).toMatchObject({
      state: 'awaiting_payment',
      urgency: 'red',
      expectedMethod: 'orange_money',
    });
  });

  it('ferme avec un paiement declare : attendu, mais dit ferme', () => {
    expect(frozen('mobile_money_unpaid', {}, { declaredPayment: true })).toMatchObject({
      state: 'awaiting_payment',
      urgency: 'red',
      daysLeft: -5,
      closed: true,
    });
    expect(active(-1)).toMatchObject({ state: 'late', closed: false });
    expect(trial(-0.2)).toMatchObject({ closed: true });
    expect(active(20, {}, { suspended_at: inDays(-1) })).toMatchObject({ closed: true });
  });

  it('carte refusee ou litige, fin deja avancee : en retard, sans jours restants', () => {
    const card = { stripe_subscription_id: 'sub_1', subscription_current_period_end: inDays(20) };
    const late = { state: 'late', urgency: 'red', endsAt: null, daysLeft: null };
    expect(due({ ...card, subscription_status: 'past_due' })).toMatchObject({
      ...late,
      closed: false,
    });
    expect(frozen('dispute', card)).toMatchObject({ ...late, closed: true });
    // Le mois suivant : cette date est passee, mais ce n'est toujours pas celle de l'impaye.
    const past = { ...card, subscription_current_period_end: inDays(-4) };
    expect(due({ ...past, subscription_status: 'past_due' })).toMatchObject(late);
    expect(frozen('past_due_overdue', past)).toMatchObject(late);
  });

  it('sans date : echeance inconnue ; resilie ou en pause : rien a suivre', () => {
    expect(due({})).toMatchObject({ state: 'unknown', daysLeft: null, urgency: null });
    expect(due({ subscription_status: 'cancelled' })).toBeNull();
    expect(due({ subscription_status: 'paused' })).toBeNull();
  });

  it('tri : en retard, puis la fin la plus proche, inconnues a la fin', () => {
    const list = [due({}), active(40), active(-1), active(5)].flatMap((d) => d ?? []);
    expect(list.sort(compareDueDates).map((d) => d.daysLeft)).toEqual([-1, 5, 40, null]);
  });
});

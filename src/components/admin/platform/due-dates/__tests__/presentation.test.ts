import { describe, expect, it } from 'vitest';
import {
  dueDateOf,
  type DueContext,
  type DueDate,
  type DueTenantRow,
} from '@/lib/billing/due-dates';
import { actionKey, daysBlock, groupOf, noActionKey, paymentOf, statusOf } from '../presentation';

// Les lignes passent par le VRAI dueDateOf : l'ecran est juge sur ce qu'il recoit.
const NOW = Date.parse('2026-12-30T07:00:00Z');
const day = (delta: number) => new Date(NOW + delta * 86_400_000).toISOString();

function due(row: Partial<DueTenantRow>, context: Partial<DueContext> = {}): DueDate {
  const result = dueDateOf(
    {
      id: 'a',
      name: 'Resto',
      slug: 'resto',
      currency: 'XOF',
      subscription_plan: 'pro',
      subscription_status: 'active',
      billing_interval: 'monthly',
      freeze_reason: null,
      trial_ends_at: null,
      subscription_current_period_end: day(20),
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
  if (!result) throw new Error('hors liste');
  return result;
}

const view = (d: DueDate) => ({
  group: groupOf(d),
  status: statusOf(d).key,
  button: actionKey(d),
  why: noActionKey(d),
  answer: paymentOf(d, NOW).answer,
  rest: paymentOf(d, NOW).rest?.key ?? null,
});

const trial = { subscription_status: 'trial', subscription_current_period_end: null };

describe('echeances: le geste et les mots par etat', () => {
  it.each([
    [
      'periode qui finit',
      due({ subscription_current_period_end: day(2) }),
      { group: 'today', status: 'toRenew', button: 'renew', answer: 'notPaid', rest: 'ends' },
    ],
    [
      'a jour',
      due({}),
      { group: 'rest', status: 'upToDate', button: null, answer: 'paidUntil', rest: 'date' },
    ],
    [
      'essai qui finit',
      due({ ...trial, trial_ends_at: day(2) }),
      { status: 'trialEnding', button: 'keep_open', answer: 'freeTrial', rest: 'ends' },
    ],
    [
      'essai termine, pas une dette',
      due({ ...trial, trial_ends_at: day(-2) }),
      { group: 'late', status: 'closed', button: 'reopen', answer: 'trialEnded', rest: 'on' },
    ],
    [
      'garde ouvert en attendant le paiement',
      due(
        { subscription_current_period_end: day(-1) },
        {
          keptOpen: { method: 'check', until: day(5), renewsPeriodEnd: day(-1) },
        },
      ),
      { status: 'awaited', button: 'recordPayment', answer: 'notPaid', rest: 'expectedOn' },
    ],
    [
      'Orange Money declare',
      due({ subscription_current_period_end: day(2) }, { declaredPayment: true }),
      { group: 'today', status: 'omToConfirm', button: 'confirm_payment', rest: 'ends' },
    ],
    [
      'suspendu et gele : la suspension passe d abord',
      due({
        suspended_at: day(-1),
        is_active: false,
        subscription_status: 'frozen',
        freeze_reason: 'mobile_money_unpaid',
      }),
      { group: 'rest', status: 'suspendedFrozen', button: 'liftSuspension' },
    ],
    [
      'suspendu seul',
      due({ suspended_at: day(-1), is_active: false }),
      { status: 'suspended', button: 'reactivate' },
    ],
    [
      'litige : rien a faire ici',
      due({ subscription_status: 'frozen', freeze_reason: 'dispute', is_active: false }),
      { group: 'late', button: null, why: 'dispute', answer: 'disputed' },
    ],
    [
      'carte dont la date vient de passer',
      due({ stripe_subscription_id: 'sub', subscription_current_period_end: day(-1) }),
      { group: 'week', status: 'cardInProgress', button: null, why: 'cardDebit', rest: 'debitOn' },
    ],
  ])('%s', (_name, d, expected) => {
    expect(view(d)).toMatchObject(expected);
  });

  it('les jours sont des jours de calendrier, pas daysLeft', () => {
    // Fin apres-demain a 01:00 : daysLeft arrondit a 2, le calendrier dit 2 ;
    // fin demain a 23:00 : daysLeft dit 2, le calendrier dit 1.
    const d = due({ subscription_current_period_end: '2026-12-31T23:00:00Z' });
    expect(d.daysLeft).toBe(2);
    expect(daysBlock(d, NOW)).toEqual({ label: 'left', days: 1 });
  });

  it('un essai fini ne se dit pas en retard', () => {
    const d = due({ ...trial, trial_ends_at: day(-2) });
    expect(daysBlock(d, NOW)).toEqual({ label: 'ended', days: 2 });
  });

  it.each([
    [
      'periode finie hier soir',
      due({ subscription_current_period_end: '2026-12-29T23:59:00Z' }),
      'late',
      'ended',
    ],
    [
      'essai fini hier soir',
      due({ ...trial, trial_ends_at: '2026-12-29T23:59:00Z' }),
      'ended',
      'on',
    ],
  ] as const)('%s: la date reste, des le premier matin', (_name, d, label, rest) => {
    expect(d.daysLeft).toBe(0);
    expect(daysBlock(d, NOW)).toEqual({ label, days: 1 });
    expect(paymentOf(d, NOW).rest?.key).toBe(rest);
  });

  it('carte dont la date est passee depuis quelques heures: prelevement en cours', () => {
    const d = due({
      stripe_subscription_id: 'sub',
      subscription_current_period_end: '2026-12-29T23:59:00Z',
    });
    expect(statusOf(d).key).toBe('cardInProgress');
    expect(daysBlock(d, NOW)).toEqual({ word: 'inProgress' });
  });
});

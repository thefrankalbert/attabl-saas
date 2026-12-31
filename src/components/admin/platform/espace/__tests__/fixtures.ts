import { dueDateOf, type DueContext, type DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

export const NOW = Date.parse('2026-12-30T07:00:00Z');
export const jour = (delta: number) => new Date(NOW + delta * 86_400_000).toISOString();

type Ligne = PlatformTenantRow & { billing_interval: string | null };

export const restaurant = (champs: Partial<Ligne> = {}): Ligne => ({
  id: 'a',
  name: 'Resto',
  slug: 'resto',
  subscription_plan: 'pro',
  subscription_status: 'active',
  billing_interval: 'monthly',
  freeze_reason: null,
  trial_ends_at: null,
  subscription_current_period_end: jour(20),
  stripe_subscription_id: null,
  is_active: true,
  deleted_at: null,
  suspended_at: null,
  suspend_reason: null,
  custom_domain: null,
  currency: 'XOF',
  city: null,
  created_at: '2026-06-01T00:00:00Z',
  ...champs,
});

/** L'echeance telle que le VRAI service la calcule, `null` s'il ne suit pas ce restaurant. */
export const echeance = (ligne: Ligne, contexte: Partial<DueContext> = {}): DueDate | null =>
  dueDateOf(
    ligne,
    {
      lastPayment: null,
      declaredPayment: false,
      keptOpen: null,
      contact: { email: null, phone: null },
      lastReminderAt: null,
      ...contexte,
    },
    NOW,
  );

const paiement = (delta: number) => ({
  date: jour(delta),
  amount: 79000,
  currency: 'XOF',
  method: 'cash',
  reference: 'REC-1',
  months: 1,
});

const essai = { subscription_status: 'trial', subscription_current_period_end: null };
const gele = (freeze_reason: string) => ({
  subscription_status: 'frozen',
  freeze_reason,
  is_active: false,
});

/** Un restaurant par etat possible, avec son contexte. */
export const CAS: Record<string, { ligne: Ligne; contexte?: Partial<DueContext> }> = {
  aJour: { ligne: restaurant(), contexte: { lastPayment: paiement(-10) } },
  finitBientot: {
    ligne: restaurant({ subscription_current_period_end: jour(2) }),
    contexte: { lastPayment: paiement(-28) },
  },
  finitDansSeizeJours: { ligne: restaurant({ subscription_current_period_end: jour(16) }) },
  impayeOuvert: {
    ligne: restaurant({ subscription_current_period_end: jour(-2) }),
    contexte: { lastPayment: paiement(-32) },
  },
  impayeFerme: {
    ligne: restaurant({
      ...gele('mobile_money_unpaid'),
      subscription_current_period_end: jour(-9),
    }),
  },
  attendu: {
    ligne: restaurant({ subscription_current_period_end: jour(-1) }),
    contexte: { keptOpen: { method: 'check', until: jour(5), renewsPeriodEnd: jour(-1) } },
  },
  orangeMoney: {
    ligne: restaurant({ subscription_current_period_end: jour(2) }),
    contexte: { declaredPayment: true },
  },
  essaiLoin: { ligne: restaurant({ ...essai, trial_ends_at: jour(10) }) },
  essaiFinit: { ligne: restaurant({ ...essai, trial_ends_at: jour(2) }) },
  essaiFini: {
    ligne: restaurant({
      ...gele('trial_expired'),
      subscription_current_period_end: null,
      trial_ends_at: jour(-2),
    }),
  },
  suspendu: { ligne: restaurant({ is_active: false, suspended_at: jour(-1) }) },
  suspenduGele: {
    ligne: restaurant({ ...gele('mobile_money_unpaid'), suspended_at: jour(-1) }),
  },
  litige: { ligne: restaurant(gele('dispute')) },
  carteAJour: { ligne: restaurant({ stripe_subscription_id: 'sub' }) },
  carteRefusee: {
    ligne: restaurant({ subscription_status: 'past_due', stripe_subscription_id: 'sub' }),
  },
  resilie: { ligne: restaurant({ subscription_status: 'cancelled', is_active: false }) },
};

export function cas(nom: string) {
  const { ligne, contexte } = CAS[nom];
  const tenant = { ...ligne, id: nom, name: nom, slug: nom };
  return { tenant, due: echeance(tenant, contexte) };
}

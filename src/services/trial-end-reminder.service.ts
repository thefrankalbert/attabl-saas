import type { SupabaseClient } from '@supabase/supabase-js';
import { createEmailService, isEmailDeliveryConfigured } from './email.service';
import { claimEvent, ownerActivationPending } from './trigger-emails.service';
import { logger } from '@/lib/logger';
import { orangeMoneyOpenFor } from '@/lib/billing/orange-money/availability';

/**
 * Rappels de fin d'essai a J-7, J-3 et J0 (decision du proprietaire du
 * 2026-12-12, qui remplace J-5 et J-2 du 2026-12-03), envoyes par la tache
 * planifiee `trial-idle-emails` (une fois par jour).
 *
 * Avis de SERVICE, pas relance commerciale: il annonce l'arret des commandes et
 * comment payer (Orange Money quand il est ouvert, sinon carte bancaire). Il
 * part donc sans lien de desabonnement, comme un avis de facturation.
 *
 * Idempotent: un seul envoi par restaurant et par rappel, garanti par le
 * creneau `activation_events.<cle>` reserve atomiquement
 * (claim_activation_event) AVANT l'envoi. Un passage manque est rattrape le
 * lendemain (fenetres "7 jours ou moins", "3 jours ou moins", "dernier jour");
 * un restaurant arrive en retard dans une fenetre ne recoit que le rappel le
 * plus proche, jamais deux mails le meme jour.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const TRIAL_END_REMINDERS = {
  j7: { daysLeft: 7, key: 'trial_end_j7_sent' },
  j3: { daysLeft: 3, key: 'trial_end_j3_sent' },
  j0: { daysLeft: 1, key: 'trial_end_j0_sent' },
} as const;

type ReminderKey = (typeof TRIAL_END_REMINDERS)[keyof typeof TRIAL_END_REMINDERS]['key'];

/** Plafond par passage (meilleur effort, la suite au passage suivant). */
const MAX_PER_RUN = 200;

/** Jours restants, arrondis au jour superieur (comme le bandeau d'essai). */
function trialDaysLeft(trialEndsAt: string, now: Date): number {
  return Math.ceil((Date.parse(trialEndsAt) - now.getTime()) / DAY_MS);
}

/** Le rappel du jour pour ce restaurant, ou `null`. Calcul pur. */
export function dueTrialEndReminder(
  trialEndsAt: string | null,
  events: Record<string, unknown> | null,
  now: Date,
): { key: ReminderKey; daysLeft: number } | null {
  if (!trialEndsAt) return null;
  const daysLeft = trialDaysLeft(trialEndsAt, now);
  if (!Number.isFinite(daysLeft) || daysLeft <= 0) return null;
  const sent = events ?? {};
  const { j7, j3, j0 } = TRIAL_END_REMINDERS;
  if (daysLeft <= j0.daysLeft) return sent[j0.key] ? null : { key: j0.key, daysLeft };
  // Les anciennes cles (J-5, J-2, avant le 2026-12-12) comptent comme deja
  // envoyees pour la fenetre qu'elles couvraient: un essai en cours ne recoit
  // pas deux fois le meme rappel le jour de la bascule.
  if (daysLeft <= j3.daysLeft) {
    return sent[j3.key] || sent[j0.key] || sent.trial_end_j2_sent
      ? null
      : { key: j3.key, daysLeft };
  }
  if (daysLeft <= j7.daysLeft) {
    return sent[j7.key] || sent[j3.key] || sent[j0.key] || sent.trial_end_j5_sent
      ? null
      : { key: j7.key, daysLeft };
  }
  return null;
}

/** Libere un creneau reserve (meilleur effort: un echec est journalise, le creneau reste pris). */
async function releaseEvent(supabase: SupabaseClient, tenantId: string, key: ReminderKey) {
  const { error } = await supabase.rpc('release_activation_event', {
    p_tenant_id: tenantId,
    p_event_key: key,
  });
  if (error)
    logger.error('Trial end reminder: libération du créneau impossible', error, { tenantId, key });
}

interface EndingTrialRow {
  id: string;
  name: string;
  slug: string;
  trial_ends_at: string | null;
  currency: string | null;
  activation_events: Record<string, unknown> | null;
  owners: { email: string | null; user_id?: string | null }[] | null;
}

/** Client service_role: lecture de tous les essais (operation de plateforme). */
export async function sendTrialEndReminders(
  supabase: SupabaseClient,
  now: Date,
): Promise<{ candidates: number; sent: number }> {
  // Sans cle d'envoi, chaque reservation serait brulee sans courriel.
  if (!isEmailDeliveryConfigured()) {
    logger.error('Trial end reminders: envoi non configure (RESEND_API_KEY), aucune reservation');
    return { candidates: 0, sent: 0 };
  }
  const { data, error } = await supabase
    .from('tenants')
    .select(
      'id, name, slug, trial_ends_at, currency, activation_events, owners:admin_users!inner(email, user_id)',
    )
    .eq('subscription_status', 'trial')
    .eq('is_active', true)
    .is('deleted_at', null)
    .is('suspended_at', null)
    .is('stripe_subscription_id', null)
    .gt('trial_ends_at', now.toISOString())
    .lte('trial_ends_at', new Date(now.getTime() + 7 * DAY_MS).toISOString())
    .is(`activation_events->>${TRIAL_END_REMINDERS.j0.key}`, null)
    .contains('owners.postes', ['owner'])
    .eq('owners.is_active', true)
    .is('owners.deleted_at', null)
    .not('owners.email', 'is', null)
    .order('trial_ends_at', { ascending: true })
    .limit(MAX_PER_RUN);
  if (error) throw error;

  const svc = createEmailService();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';
  let candidates = 0;
  let sent = 0;
  for (const tenant of (data ?? []) as EndingTrialRow[]) {
    const due = dueTrialEndReminder(tenant.trial_ends_at, tenant.activation_events, now);
    const owner = tenant.owners?.find((o) => o.email);
    const email = owner?.email;
    if (!due || !email) continue;
    candidates++;
    // R3: compte jamais active (client cree par la console): pas de rappel,
    // son lien mene a une connexion que le gerant ne peut pas encore faire.
    if (await ownerActivationPending(supabase, owner?.user_id)) continue;
    if (!(await claimEvent(supabase, tenant.id, due.key))) continue;
    // Un delai ou une coupure n'est pas rejoue (l'envoi a pu aboutir chez le
    // prestataire malgre l'erreur). Un refus NET (`refused`): rien n'est parti,
    // le creneau est libere et le passage suivant retente. Une adresse bloquee
    // garde son creneau: la retenter ne servirait a rien.
    const result = await svc.sendTrialEndReminderEmail(email, {
      restaurantName: tenant.name,
      subscriptionUrl: `${appUrl}/sites/${tenant.slug}/admin/subscription`,
      daysLeft: due.daysLeft,
      payWith: orangeMoneyOpenFor(tenant.currency) ? 'orange_money' : 'card',
    });
    if (result.success) sent++;
    else {
      logger.error('Trial end reminder failed to send', undefined, { tenantId: tenant.id });
      if (result.refused) await releaseEvent(supabase, tenant.id, due.key);
    }
  }
  if ((data ?? []).length === MAX_PER_RUN) {
    logger.warn('Trial end reminders: plafond atteint, la suite au prochain passage', {
      cap: MAX_PER_RUN,
    });
  }
  return { candidates, sent };
}

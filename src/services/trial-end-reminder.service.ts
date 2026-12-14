import type { SupabaseClient } from '@supabase/supabase-js';
import { createEmailService, isEmailDeliveryConfigured } from './email.service';
import { claimEvent, ownerActivationPending } from './trigger-emails.service';
import { logger } from '@/lib/logger';

/**
 * Rappels de fin d'essai a J-5 et J-2 (decision du proprietaire, 2026-12-03),
 * envoyes par la tache planifiee `trial-idle-emails` (une fois par jour).
 *
 * Avis de SERVICE, pas relance commerciale: il annonce l'arret des commandes et
 * comment payer (carte bancaire). Il part donc sans lien de desabonnement,
 * comme un avis de facturation.
 *
 * Idempotent: un seul envoi par restaurant et par rappel, garanti par le
 * creneau `activation_events.<cle>` reserve atomiquement
 * (claim_activation_event) AVANT l'envoi. Un passage manque est rattrape le
 * lendemain (fenetres "5 jours ou moins", "2 jours ou moins"); un restaurant
 * arrive en retard dans la fenetre J-2 ne recoit que J-2, jamais deux mails
 * le meme jour.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const TRIAL_END_REMINDERS = {
  j5: { daysLeft: 5, key: 'trial_end_j5_sent' },
  j2: { daysLeft: 2, key: 'trial_end_j2_sent' },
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
  const { j5, j2 } = TRIAL_END_REMINDERS;
  if (daysLeft <= j2.daysLeft) return sent[j2.key] ? null : { key: j2.key, daysLeft };
  if (daysLeft <= j5.daysLeft) return sent[j5.key] ? null : { key: j5.key, daysLeft };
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
      'id, name, slug, trial_ends_at, activation_events, owners:admin_users!inner(email, user_id)',
    )
    .eq('subscription_status', 'trial')
    .eq('is_active', true)
    .is('deleted_at', null)
    .is('suspended_at', null)
    .is('stripe_subscription_id', null)
    .gt('trial_ends_at', now.toISOString())
    .lte('trial_ends_at', new Date(now.getTime() + 5 * DAY_MS).toISOString())
    .is(`activation_events->>${TRIAL_END_REMINDERS.j2.key}`, null)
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

'use server';

import { headers } from 'next/headers';
import { logger } from '@/lib/logger';
import { betaFeedbackLimiter, getClientIpFromHeaders } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { BETA_ACCESS_CODE_MIN_LENGTH, isBetaAccessCodeValid } from '@/lib/auth/beta-access-code';
import { requireSuperAdmin } from '@/lib/auth/require-super-admin';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { AuthError } from '@/lib/auth/get-session';
import { ServiceError } from '@/services/errors';
import { createBetaFeedbackService } from '@/services/beta-feedback.service';
import {
  betaFeedbackSchema,
  betaFeedbackUpdateSchema,
  type BetaFeedbackFormValues,
} from '@/lib/validations/beta-feedback.schema';

export type BetaFeedbackResult =
  { success: true } | { success: false; error: 'rateLimited' | 'invalid' | 'failed' | 'access' };

/**
 * Formulaire public des testeurs. Ordre : limite de debit -> pot de miel ->
 * zod -> insertion. L'insertion se fait avec le client service_role parce que
 * la table est fermee aux cles publiques (sinon la cle anon permettrait
 * d'ecrire directement en contournant ces trois controles).
 *
 * `siteWeb` est le pot de miel : invisible pour un humain, rempli par les
 * robots. On repond "succes" sans rien enregistrer pour ne pas trahir le piege.
 */
export async function actionSubmitBetaFeedback(
  values: BetaFeedbackFormValues,
  siteWeb: string,
  codeAcces = '',
): Promise<BetaFeedbackResult> {
  const ip = getClientIpFromHeaders(await headers());
  const { success: allowed, limit } = await betaFeedbackLimiter.check(ip);
  // limit 0 = limiteur indisponible (Redis en panne, fail-closed) : ce n'est pas
  // le testeur qui envoie trop, on lui dit de reessayer plus tard.
  if (!allowed) return { success: false, error: limit === 0 ? 'failed' : 'rateLimited' };

  if (siteWeb) {
    logger.info('Beta feedback honeypot triggered');
    return { success: true };
  }

  // Formulaire ferme aux inconnus quand BETA_ACCESS_CODE est defini : les retours
  // finissent dans l'atelier automatique, donc seul le bon code (lien partage dans le
  // groupe) passe. Un compte connecte ne suffit pas : l'inscription est publique.
  // Sans variable, le formulaire reste ouvert. Un code trop court est refuse pour tous.
  const expected = process.env.BETA_ACCESS_CODE;
  if (expected) {
    if (expected.length < BETA_ACCESS_CODE_MIN_LENGTH) {
      logger.error('BETA_ACCESS_CODE is too short, form closed');
      return { success: false, error: 'failed' };
    }
    if (typeof codeAcces !== 'string' || !isBetaAccessCodeValid(codeAcces, expected)) {
      logger.warn('Beta feedback refused: missing or wrong access code');
      return { success: false, error: 'access' };
    }
  }

  const parsed = betaFeedbackSchema.safeParse(values);
  if (!parsed.success) return { success: false, error: 'invalid' };

  try {
    await createBetaFeedbackService(createAdminClient()).create(parsed.data);
  } catch (err) {
    // Jamais l'erreur complete : une violation de CHECK renvoie "Failing row
    // contains (...)" avec le prenom, le numero et le texte du testeur.
    const cause = err instanceof ServiceError ? (err.details as { code?: string }) : undefined;
    logger.error('Beta feedback insert failed', undefined, { code: cause?.code });
    return { success: false, error: 'failed' };
  }

  logger.info('Beta feedback received', {
    typeRetour: parsed.data.typeRetour,
    note: parsed.data.typeRetour === 'experience' ? parsed.data.noteGlobale : undefined,
  });
  return { success: true };
}

/**
 * Changement de statut et note interne : super administrateur aal2, dernier
 * code de moins de 15 min. La politique UPDATE de `beta_feedback` exige la meme
 * fenetre (migration de la PR #645) : a 12 h, l'ecriture etait refusee en
 * silence par la base ("Retour introuvable"), sans proposer la re-saisie du code.
 */
export async function actionUpdateBetaFeedback(input: {
  id: string;
  statut: string;
  noteInterne?: string;
}): Promise<{ success?: boolean; error?: string; code?: string }> {
  try {
    const { supabase } = await requireSuperAdmin({
      recentWithinSeconds: FENETRE_SENSIBLE_SECONDES,
    });
    const parsed = betaFeedbackUpdateSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    // Le panneau appelle router.refresh() apres succes : pas de revalidatePath en double.
    await createBetaFeedbackService(supabase).update(parsed.data);
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, code: err.code };
    if (err instanceof ServiceError) return { error: err.message };
    logger.error('Beta feedback update failed', undefined, {
      name: err instanceof Error ? err.name : typeof err,
    });
    return { error: 'Mise à jour impossible' };
  }
}

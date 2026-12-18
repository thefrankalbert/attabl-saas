import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/logger';
import { AuthError, authErrorFromRaison } from '@/lib/auth/get-session';
import {
  pendingPasswordStep,
  PASSWORD_RESET_REQUIRED_CODE,
  PASSWORD_RESET_REQUIRED_MESSAGE,
} from '@/lib/auth/password-step';
import {
  FENETRE_PLATEFORME_SECONDES,
  verifierSessionPlateforme,
} from '@/lib/auth/session-plateforme';

export interface SuperAdminContext {
  user: { id: string; email: string };
  supabase: Awaited<ReturnType<typeof createClient>>;
}

/**
 * Returns true if the authenticated user holds platform super-admin rights.
 *
 * A user is super-admin if ANY of their admin_users rows carries the
 * is_super_admin flag. The flag is verified server-side against the DB - never trusted from the client or from
 * user_metadata (which the user can edit).
 */
export async function isSuperAdmin(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<boolean> {
  return (await superAdminStatus(supabase, userId)) === 'oui';
}

/**
 * Variante a trois etats pour les gardes qui doivent REFUSER en cas de doute:
 * 'erreur' quand la lecture echoue (isSuperAdmin rend alors false).
 */
export async function superAdminStatus(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<'oui' | 'non' | 'erreur'> {
  const { data, error } = await supabase
    .from('admin_users')
    .select('is_super_admin')
    .eq('user_id', userId)
    // A revoked operator (banned or soft-deleted) must lose god mode, not keep
    // it: only LIVE memberships can confer super-admin.
    .eq('is_active', true)
    .is('deleted_at', null);

  if (error) {
    logger.error('isSuperAdmin: lookup failed', error, { userId });
    return 'erreur';
  }

  return (data ?? []).some((row) => row.is_super_admin === true) ? 'oui' : 'non';
}

/**
 * Gate a server action / API route behind platform super-admin rights.
 *
 * Use this for god-mode operations (suspend/delete tenant, ban user, ...).
 * Owners and tenant admins are NOT super-admins: this is strictly the platform
 * operator. Always verifies against auth.getUser() (server-validated token).
 *
 * Session de plateforme conforme exigee (`verifierSessionPlateforme`): aal2,
 * facteurs approuves, dernier code TOTP de moins de `recentWithinSeconds`
 * (12 h par defaut, 15 min pour les gestes sensibles). Une preuve trop
 * ancienne leve 403 avec le code `reverification_requise`.
 *
 * @throws {AuthError} 401 if not authenticated, 403 if not super-admin.
 */
export async function requireSuperAdmin(
  options: { recentWithinSeconds?: number } = {},
): Promise<SuperAdminContext> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new AuthError('Non authentifie', 401);
  }

  // Mot de passe a definir (lien de recuperation ou d'activation): aucun geste de plateforme.
  if (pendingPasswordStep(user)) {
    throw new AuthError(PASSWORD_RESET_REQUIRED_MESSAGE, 403, PASSWORD_RESET_REQUIRED_CODE);
  }

  if (!(await isSuperAdmin(supabase, user.id))) {
    logger.warn('Non-super-admin attempted a platform action', { userId: user.id });
    throw new AuthError('Accès réservé au super administrateur', 403);
  }

  // Le super administrateur DOIT etre en double authentification (audit
  // K6.13): sans facteur, en session aal1, avec un facteur non approuve ou une
  // preuve trop ancienne, aucune operation "mode dieu".
  const verdict = await verifierSessionPlateforme(supabase, user, {
    recentWithinSeconds: options.recentWithinSeconds ?? FENETRE_PLATEFORME_SECONDES,
  });
  if (!verdict.ok) {
    logger.warn('Super-admin platform action refused', {
      userId: user.id,
      raison: verdict.raison,
    });
    throw await authErrorFromRaison(verdict.raison);
  }

  return { user: { id: user.id, email: user.email ?? '' }, supabase };
}

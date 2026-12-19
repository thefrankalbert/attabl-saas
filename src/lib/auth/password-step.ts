import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Etape de mot de passe encore due (lien "mot de passe oublie" ou lien
 * d'activation d'un client cree par la console).
 *
 * L'ETAT VIT COTE SERVEUR, dans `app_metadata.password_step` (non modifiable par
 * l'utilisateur): pose par /auth/callback et /api/activation APRES la
 * verification du lien, retire par /api/reset-password quand le mot de passe est
 * change. Aucun cookie ne porte cet etat: fermer le navigateur, effacer un
 * cookie ou changer d'appareil ne leve rien. TOUJOURS lu depuis `auth.getUser()`
 * (lecture fraiche du serveur Auth), jamais depuis un cookie ni un jeton.
 *
 * Perimetre assume: la garde vise l'usage normal (interface, actions, API). Qui
 * detient la session d'un lien possede deja la boite mail du compte et peut en
 * changer le mot de passe: la garde n'est pas un rempart contre lui.
 */
export const PASSWORD_STEP_KEY = 'password_step';
export type PasswordStep = 'recovery' | 'activation';

/** Code stable renvoye aux actions et API tant que le mot de passe n'est pas defini. */
export const PASSWORD_RESET_REQUIRED_CODE = 'password_reset_required';
export const PASSWORD_RESET_REQUIRED_MESSAGE =
  'Changez votre mot de passe avant de continuer (lien de reinitialisation).';

type MetadataCarrier = { app_metadata?: Record<string, unknown> | null };

/** Etape due pour ce compte (lue sur l'objet `user` de `auth.getUser()`), sinon null. */
export function pendingPasswordStep(user: MetadataCarrier | null | undefined): PasswordStep | null {
  const step = user?.app_metadata?.[PASSWORD_STEP_KEY];
  return step === 'recovery' || step === 'activation' ? step : null;
}

/** Cles liees au drapeau: la session qui a consomme le lien et l'heure de la pose. */
export const PASSWORD_STEP_SESSION_KEY = 'password_step_session';
export const PASSWORD_STEP_AT_KEY = 'password_step_at';

/** Duree pendant laquelle la session du lien peut changer le mot de passe sans autre preuve. */
export const PASSWORD_STEP_GRANT_MS = 60 * 60 * 1000;

/**
 * Identifiant de la session courante, lu dans le jeton VERIFIE (`getClaims`),
 * jamais dans un cookie ni un champ du client. Chaine vide si illisible.
 */
export async function currentSessionId(supabase: Pick<SupabaseClient, 'auth'>): Promise<string> {
  try {
    const { data } = await supabase.auth.getClaims();
    const id = data?.claims?.session_id;
    return typeof id === 'string' ? id : '';
  } catch {
    return '';
  }
}

/**
 * Le changement de mot de passe sans autre preuve n'est accorde qu'a la session
 * qui a consomme le lien, dans l'heure qui suit la pose. Une autre session du
 * compte (appareil vole), un drapeau plus vieux ou pose avant ce controle (pas
 * de session memorisee) ne l'obtiennent pas. Les gardes, elles, restent
 * fermees tant que le drapeau est la: un nouveau lien ecrase l'ancien.
 */
export function passwordStepGrantsSession(
  user: MetadataCarrier | null | undefined,
  sessionId: string,
  now: number = Date.now(),
): boolean {
  if (!pendingPasswordStep(user) || sessionId === '') return false;
  const meta = user?.app_metadata;
  const at = Date.parse(String(meta?.[PASSWORD_STEP_AT_KEY] ?? ''));
  return (
    meta?.[PASSWORD_STEP_SESSION_KEY] === sessionId &&
    Number.isFinite(at) &&
    now - at >= 0 &&
    now - at < PASSWORD_STEP_GRANT_MS
  );
}

/**
 * Pose (`step`, avec la session du lien) ou retire (null) le drapeau avec le
 * client service_role. Session et heure sont ecrites et effacees AVEC lui.
 * `app_metadata` est FUSIONNE par GoTrue (les autres cles restent), une cle a
 * null est supprimee. Renvoie faux en cas d'echec: l'appelant ferme (refus).
 */
export async function setPasswordStep(
  admin: Pick<SupabaseClient, 'auth'>,
  userId: string,
  step: PasswordStep | null,
  sessionId?: string,
): Promise<boolean> {
  try {
    const { error } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: {
        [PASSWORD_STEP_KEY]: step,
        [PASSWORD_STEP_SESSION_KEY]: step ? (sessionId ?? null) : null,
        [PASSWORD_STEP_AT_KEY]: step ? new Date().toISOString() : null,
      },
    });
    return !error;
  } catch {
    return false;
  }
}

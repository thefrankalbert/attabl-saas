import 'server-only';

import { cookies } from 'next/headers';
import { RECOVERY_MARKER_COOKIE, recoveryMarkerOwner } from '@/lib/auth/recovery-marker';
import { ACTIVATION_MARKER_COOKIE, activationMarkerOwner } from '@/lib/auth/activation-token';
import { redirectToResetPassword } from '@/lib/auth/redirect-to-main';

/** Code stable renvoye aux actions et API quand le mot de passe doit d'abord etre defini. */
export const PASSWORD_RESET_REQUIRED_CODE = 'password_reset_required';
export const PASSWORD_RESET_REQUIRED_MESSAGE =
  'Changez votre mot de passe avant de continuer (lien de reinitialisation).';

/**
 * Etape de mot de passe encore due: `recovery` (lien "mot de passe oublie") ou
 * `activation` (lien d'activation d'un client cree par la console), sinon null.
 * Vrai tant qu'un marqueur signe pour CE compte est present, MEME EXPIRE: la
 * session vivante ne libere rien, /api/reset-password refuse alors le marqueur
 * et la page propose de redemander un lien. Un marqueur d'un autre compte ou
 * falsifie est ignore.
 *
 * Une session ouverte par un tel lien est une session complete: sans cette
 * garde, la personne atteignait le tableau de bord sans jamais definir son mot
 * de passe. Le marqueur est efface par /api/reset-password quand le changement
 * reussit, ou a la deconnexion.
 */
export async function pendingPasswordStep(
  userId: string,
): Promise<'recovery' | 'activation' | null> {
  const store = await cookies();
  const recovery = store.get(RECOVERY_MARKER_COOKIE)?.value;
  if (recovery && recoveryMarkerOwner(recovery) === userId) return 'recovery';
  const activation = store.get(ACTIVATION_MARKER_COOKIE)?.value;
  if (activation && activationMarkerOwner(activation) === userId) return 'activation';
  return null;
}

export async function hasPendingRecovery(userId: string): Promise<boolean> {
  return (await pendingPasswordStep(userId)) !== null;
}

/** Garde de PAGE: renvoie vers la page du mot de passe tant que ce n'est pas fait. */
export async function enforceRecoveryDone(user: { id: string }): Promise<void> {
  const step = await pendingPasswordStep(user.id);
  if (step) redirectToResetPassword(step === 'activation');
}

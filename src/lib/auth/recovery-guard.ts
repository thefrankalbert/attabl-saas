import 'server-only';

import { cookies } from 'next/headers';
import { RECOVERY_MARKER_COOKIE, recoveryMarkerOwner } from '@/lib/auth/recovery-marker';
import { redirectToResetPassword } from '@/lib/auth/redirect-to-main';

/** Code stable renvoye aux actions et API quand le mot de passe doit d'abord etre change. */
export const PASSWORD_RESET_REQUIRED_CODE = 'password_reset_required';
export const PASSWORD_RESET_REQUIRED_MESSAGE =
  'Changez votre mot de passe avant de continuer (lien de reinitialisation).';

/**
 * Vrai tant qu'un marqueur de recuperation signe pour CE compte est present,
 * MEME EXPIRE: la session vivante ne libere rien, /api/reset-password refuse alors
 * le marqueur et la page propose de redemander un lien. Un marqueur d'un autre
 * compte ou falsifie est ignore.
 *
 * Une session ouverte par un lien "mot de passe oublie" est une session
 * complete: sans cette garde, la personne atteignait le tableau de bord sans
 * jamais changer son mot de passe. Le marqueur est efface par
 * /api/reset-password quand le changement reussit, ou a la deconnexion.
 */
export async function hasPendingRecovery(userId: string): Promise<boolean> {
  const token = (await cookies()).get(RECOVERY_MARKER_COOKIE)?.value;
  return !!token && recoveryMarkerOwner(token) === userId;
}

/** Garde de PAGE: renvoie vers /reset-password tant que le changement n'est pas fait. */
export async function enforceRecoveryDone(user: { id: string }): Promise<void> {
  if (await hasPendingRecovery(user.id)) redirectToResetPassword();
}

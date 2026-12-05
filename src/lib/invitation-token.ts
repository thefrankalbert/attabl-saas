import { createHash, randomBytes } from 'crypto';

/**
 * Jeton d'invitation (lots 4 des roles, conception A.6 et A.8).
 *
 * 32 octets aleatoires en hexadecimal. La base ne garde que l'EMPREINTE
 * sha256 (`invitations.token_hash`) : le jeton brut n'existe que dans le lien
 * remis a l'employe (fragment `#t=`) ou dans l'e-mail qui part dans sa boite.
 * L'empreinte est calculee comme en base (sha256 de l'UTF-8, en hexadecimal),
 * pour que les liens deja partis retrouvent leur invitation.
 */
export const INVITATION_TOKEN_PATTERN = /^[a-f0-9]{64}$/;

export function generateInvitationToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

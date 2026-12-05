/**
 * Constantes et utilitaires partages par les services d'invitation (e-mail et
 * lien WhatsApp, lot 4 des roles).
 */

// Reduced from 72h to 24h per security audit - shorter window limits exposure
// if the token leaks via browser history, CDN logs, or Referer headers.
const TOKEN_EXPIRY_HOURS = 24;

/**
 * Colonnes lues d'une invitation. Ni `token` ni `token_hash` : le jeton brut
 * n'est rendu qu'une fois, a la creation (lot 4, conception A.8, constat M9).
 */
export const INVITATION_COLUMNS =
  'id, tenant_id, canal, email, prenom_prevu, postes, permission_overrides, invited_by, expires_at, status, created_at, accepted_at';

/** Code d'erreur rendu en jsonb par les fonctions d'adhesion (contre-audit v2, N1). */
export function membershipError(data: unknown): string | null {
  if (data && typeof data === 'object' && 'error' in data) {
    const code = (data as { error: unknown }).error;
    return typeof code === 'string' ? code : 'UNKNOWN';
  }
  return null;
}

export const INVITER_NOT_ALLOWED_MESSAGE =
  "La personne qui vous a invite n'a plus le droit de le faire. Demandez une nouvelle invitation.";

/**
 * Verification de l'invitant impossible pour le moment (lecture en panne).
 * Refus technique reessayable : ni l'invitation ni le compte ne sont touches.
 */
export const INVITER_CHECK_UNAVAILABLE_MESSAGE =
  'Verification impossible pour le moment. Reessayez dans un instant.';

export function getExpiresAt(): string {
  const date = new Date();
  date.setHours(date.getHours() + TOKEN_EXPIRY_HOURS);
  return date.toISOString();
}

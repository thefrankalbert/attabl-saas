/**
 * Liens de l'invitation par WhatsApp (lot 4 des roles, conception A.1).
 *
 * Fonctions pures, sans dependance : elles tournent cote serveur (route de
 * creation) comme cote navigateur (liste de l'equipe).
 */

const DEFAULT_ORIGIN = 'https://attabl.com';

function appOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_ORIGIN).replace(/\/+$/, '');
}

/**
 * Lien d'acceptation. Le jeton voyage dans le FRAGMENT (`#t=`) : le navigateur
 * ne l'envoie a aucun serveur (ni journaux d'acces, ni Referer, ni apercu de
 * lien de WhatsApp). Jamais en `?token=`.
 */
export function buildInviteUrl(token: string, origin: string = appOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/auth/accept-invite#t=${token}`;
}

/**
 * Texte pre-rempli de WhatsApp, sans numero : WhatsApp ouvre le choix du
 * contact. ASCII seulement.
 */
export function buildInviteWhatsAppText(
  inviteUrl: string,
  restaurantName: string,
  firstName?: string | null,
): string {
  const hello = firstName?.trim() ? `Bonjour ${firstName.trim()}, ` : 'Bonjour, ';
  return `${hello}rejoignez l'equipe de ${restaurantName} sur ATTABL : ${inviteUrl}`;
}

export function buildInviteWhatsAppUrl(
  inviteUrl: string,
  restaurantName: string,
  firstName?: string | null,
): string {
  return `https://wa.me/?text=${encodeURIComponent(
    buildInviteWhatsAppText(inviteUrl, restaurantName, firstName),
  )}`;
}

/**
 * Lien d'activation d'un client cree par la console super admin. Meme regle
 * que l'invitation: le jeton reste dans le FRAGMENT `#t=`, jamais en `?`.
 */
export function buildActivationUrl(token: string, origin: string = appOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/auth/activation#t=${token}`;
}

/** Message WhatsApp pre-rempli pour le gerant (sans numero). ASCII seulement. */
export function buildActivationWhatsAppUrl(
  activationUrl: string,
  restaurantName: string,
  ownerName?: string | null,
): string {
  const hello = ownerName?.trim() ? `Bonjour ${ownerName.trim()}, ` : 'Bonjour, ';
  const text = `${hello}votre restaurant ${restaurantName} vous attend sur ATTABL. Choisissez votre mot de passe ici (lien valable 7 jours) : ${activationUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Lien pour ecrire a un membre qui a donne son numero. `wa.me` attend les
 * chiffres seuls, indicatif compris : un numero SANS indicatif (sans le "+")
 * ferait un lien qui n'aboutit pas, donc null (audit PR #550 F6). Null aussi
 * quand il ne reste pas assez de chiffres pour un numero.
 */
export function buildContactWhatsAppUrl(phone: string | null | undefined): string | null {
  const raw = (phone ?? '').trim();
  if (!raw.startsWith('+')) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}

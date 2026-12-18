/**
 * Adresse masquee pour l'afficher a la personne qui active un compte:
 * premiere lettre du nom, puis `***`, domaine entier (`f***@gmail.com`).
 * Assez pour reconnaitre SON adresse, pas assez pour la livrer a un tiers.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

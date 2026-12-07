/**
 * Cle de site du controle dont le jeton part vers Supabase Auth (et non vers
 * notre serveur). Si `NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE` existe (cle
 * Cloudflare de type "Invisible", dont la cle secrete est celle saisie dans
 * Supabase), ce controle l'utilise: aucune interface, jamais de defi visible.
 * Sinon on garde la cle habituelle (comportement d'avant).
 *
 * Lecture a l'appel, avec le nom litteral: Next ne remplace que
 * `process.env.NEXT_PUBLIC_X` ecrit tel quel.
 */
export function cleControleSupabase(cleApplication: string): {
  siteKey: string;
  invisible: boolean;
} {
  const invisible = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE ?? '').trim();
  return invisible
    ? { siteKey: invisible, invisible: true }
    : { siteKey: cleApplication, invisible: false };
}

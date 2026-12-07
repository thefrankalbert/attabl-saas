import 'server-only';

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { redirectToMfa, redirectToUnauthorized } from '@/lib/auth/redirect-to-main';
import { currentAssuranceLevel, decideMfaGate, hasVerifiedFactor } from '@/lib/auth/mfa-assurance';
import { verifierSessionPlateforme } from '@/lib/auth/session-plateforme';

/**
 * Garde de double authentification des pages et layouts serveur.
 *
 * `user` DOIT venir d'un `auth.getUser()` deja fait par l'appelant (facteurs
 * lus cote serveur). Un compte avec facteur et session aal1 est envoye sur
 * /auth/mfa; avec `requireEnrollment` (super administrateur), un compte SANS
 * facteur y est envoye aussi, pour l'activer. Le niveau n'est lu (un appel de
 * plus) que si le compte a un facteur.
 */
export async function enforceMfa(
  supabase: Pick<SupabaseClient, 'auth'>,
  user: Pick<User, 'factors'>,
  options: { next: string; requireEnrollment: boolean },
): Promise<void> {
  const hasFactor = hasVerifiedFactor(user);
  const level = hasFactor ? await currentAssuranceLevel(supabase) : null;
  const decision = decideMfaGate({
    hasFactor,
    level,
    requireEnrollment: options.requireEnrollment,
  });
  if (decision !== 'ok') redirectToMfa(options.next);
}

/**
 * Garde de PAGE du perimetre plateforme (super administrateur, y compris en
 * proprietaire virtuel), a appeler apres `enforceMfa`. Meme verdict que les
 * routes et actions (`verifierSessionPlateforme`, 12 h par defaut):
 *   - code a saisir ou a resaisir -> /auth/mfa?next=..., qui montre le champ
 *     du code meme en session aal2 quand la preuve est trop ancienne;
 *   - facteur non approuve ou niveau illisible -> /unauthorized (pas de boucle:
 *     /auth/mfa n'y renvoie jamais).
 */
export async function enforcePlateforme(
  supabase: Pick<SupabaseClient, 'auth' | 'rpc'>,
  user: Pick<User, 'id'>,
  options: { next: string; recentWithinSeconds?: number },
): Promise<void> {
  const verdict = await verifierSessionPlateforme(supabase, user, {
    recentWithinSeconds: options.recentWithinSeconds,
  });
  if (verdict.ok) return;
  if (verdict.raison === 'mfa_requise' || verdict.raison === 'reverification_requise') {
    redirectToMfa(options.next);
  }
  redirectToUnauthorized();
}

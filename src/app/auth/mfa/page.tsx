import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { MfaStep } from '@/components/auth/MfaStep';
import { MfaStatusError } from '@/components/auth/MfaStatusError';
import { createClient } from '@/lib/supabase/server';
import { currentAssuranceLevel, decideMfaPage, hasVerifiedFactor } from '@/lib/auth/mfa-assurance';
import { isSuperAdmin, superAdminStatus } from '@/lib/auth/require-super-admin';
import { resolveMfaNext } from '@/lib/auth/post-login-redirect';
import {
  FENETRE_SENSIBLE_SECONDES,
  verifierSessionPlateforme,
} from '@/lib/auth/session-plateforme';
import { estEspaceRestaurant, nextExigePreuvePlateforme } from '@/lib/auth/next-exige-plateforme';

export const dynamic = 'force-dynamic';

interface MfaPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

/**
 * Double authentification apres le mot de passe ou le retour OAuth (K6.13).
 *
 * Tout se decide ici, cote serveur, depuis `auth.getUser()` (facteurs) et le
 * niveau verifie du jeton: jamais depuis ce que dit le navigateur. Les regles
 * de `decideMfaPage` excluent la boucle de redirection (voir ses tests).
 */
export default async function MfaPage({ searchParams }: MfaPageProps) {
  const params = await searchParams;
  const next = resolveMfaNext(typeof params.next === 'string' ? params.next : null);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const hasFactor = hasVerifiedFactor(user);
  const level = user && hasFactor ? await currentAssuranceLevel(supabase) : null;
  // Compte de plateforme deja en aal2 mais dont le dernier code est trop ancien:
  // il resaisit un code ici. Plus de 12 h pour la console; plus de 15 min pour
  // l'espace d'un restaurant dont il n'est pas membre (proprietaire virtuel,
  // audit L2-M1 : le layout admin l'envoie ici avec cette fenetre, la page doit
  // donc la reprendre, sinon elle le renverrait au layout, qui le renverrait
  // ici). Les gestes a 15 min de la console passent par la boite de dialogue.
  // Seule cette raison ouvre le formulaire; un facteur non approuve n'y est PAS
  // renvoye (il n'obtiendrait jamais de preuve valide: boucle).
  let reverification = false;
  if (
    user &&
    level === 'aal2' &&
    (await isSuperAdmin(supabase, user.id)) &&
    // Pas de code inutile: un super administrateur membre direct de la page visee
    // n'a pas besoin de la preuve de plateforme pour y entrer.
    (await nextExigePreuvePlateforme(supabase, user.id, next))
  ) {
    const verdict = await verifierSessionPlateforme(
      supabase,
      user,
      estEspaceRestaurant(next) ? { recentWithinSeconds: FENETRE_SENSIBLE_SECONDES } : {},
    );
    reverification = !verdict.ok && verdict.raison === 'reverification_requise';
  }
  // Activation exigee seulement pour un compte plateforme ('oui'). Si la lecture
  // du statut ECHOUE, on ne montre PAS l'activation (un compte ordinaire la
  // verrait a tort) et on ne laisse pas passer non plus: message d'erreur avec
  // "Reessayer".
  const statut = user && !hasFactor ? await superAdminStatus(supabase, user.id) : 'non';
  if (statut === 'erreur') {
    return (
      <AuthShell scene="confirm">
        <MfaStatusError />
      </AuthShell>
    );
  }
  const mustEnroll = statut === 'oui';
  const decision = decideMfaPage({
    signedIn: !!user,
    hasFactor,
    level,
    mustEnroll,
    reverification,
  });

  if (decision === 'login') redirect('/login');
  if (decision === 'continue') redirect(next);

  return (
    <AuthShell scene="confirm">
      <MfaStep mode={decision} next={next} />
    </AuthShell>
  );
}

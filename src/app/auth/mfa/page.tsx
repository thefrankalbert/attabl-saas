import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { MfaStep } from '@/components/auth/MfaStep';
import { createClient } from '@/lib/supabase/server';
import { currentAssuranceLevel, decideMfaPage, hasVerifiedFactor } from '@/lib/auth/mfa-assurance';
import { isSuperAdmin, superAdminStatus } from '@/lib/auth/require-super-admin';
import { resolveMfaNext } from '@/lib/auth/post-login-redirect';
import { verifierSessionPlateforme } from '@/lib/auth/session-plateforme';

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
  // Compte de plateforme deja en aal2 mais dont le dernier code a plus de 12 h
  // (ou 15 min pour un geste sensible): il resaisit un code ici. Seule cette
  // raison ouvre le formulaire; un facteur non approuve n'y est PAS renvoye
  // (il n'obtiendrait jamais de preuve valide: boucle).
  let reverification = false;
  if (user && level === 'aal2' && (await isSuperAdmin(supabase, user.id))) {
    const verdict = await verifierSessionPlateforme(supabase, user);
    reverification = !verdict.ok && verdict.raison === 'reverification_requise';
  }
  // Echec ferme: si la lecture du statut echoue, on exige l'enrolement comme pour un compte plateforme.
  const mustEnroll = !!user && !hasFactor && (await superAdminStatus(supabase, user.id)) !== 'non';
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

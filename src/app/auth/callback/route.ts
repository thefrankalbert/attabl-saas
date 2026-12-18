import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { verifyOrigin } from '@/lib/csrf';
import { getClientIp, invitationAcceptLimiter } from '@/lib/rate-limit';
import { hashEmail } from '@/lib/hash-email';
import { createSignupService } from '@/services/signup.service';
import { ServiceError } from '@/services/errors';
import { pickOnboardingTenantIndex } from '@/lib/onboarding/select-onboarding-tenant';
import { mapMembershipRows, postLoginDestination } from '@/lib/auth/post-login-destination';
import {
  APPAREIL_CONNU_COOKIE,
  cookieAppareilDeLaRequete,
  optionsCookieAppareil,
} from '@/lib/auth/appareil-connu';
import { traiterConnexionReussie } from '@/lib/auth/alerte-nouvelle-connexion';
import { hasVerifiedFactor } from '@/lib/auth/mfa-assurance';
import {
  INVITE_INTENT_COOKIE,
  inviteIntentCookieOptions,
  readInviteIntent,
} from '@/lib/auth/invite-intent';
import { currentSessionId, setPasswordStep } from '@/lib/auth/password-step';

/**
 * Le lien de recuperation ouvre une session COMPLETE: on marque le compte cote
 * serveur (app_metadata.password_step) pour que les gardes l'obligent a definir
 * son mot de passe. ECHEC FERME: si le drapeau ne peut pas etre pose, la session
 * qui vient d'etre ouverte est refermee et la personne redemande un lien.
 */
async function markRecoveryOrCloseSession(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string | undefined,
): Promise<boolean> {
  let marked = false;
  // Le drapeau est lie a la session ouverte par ce lien (voir password-step.ts).
  const sessionId = await currentSessionId(supabase);
  if (userId && sessionId) {
    try {
      marked = await setPasswordStep(createAdminClient(), userId, 'recovery', sessionId);
    } catch (err) {
      logger.error('Recovery: client admin indisponible', { error: String(err) });
    }
  }
  if (!marked) {
    logger.error('Recovery: drapeau password_step non pose, session refermee');
    await supabase.auth.signOut({ scope: 'local' });
  }
  return marked;
}

/**
 * Efface le cookie d'invitation par lien (lot 4, conception A.3 point 6) : tout
 * passage par le callback qui ne mene pas a l'ecran de confirmation le retire,
 * pour qu'il ne detourne jamais une connexion ou une inscription ulterieure.
 */
function clearInviteIntent(response: NextResponse): NextResponse {
  response.cookies.set(INVITE_INTENT_COOKIE, '', { ...inviteIntentCookieOptions(), maxAge: 0 });
  return response;
}

/** Longueur maximale d'un `token_hash` accepte (un vrai fait 56 caracteres). */
const TOKEN_HASH_MAX = 256;

/**
 * POST /auth/callback (champs `token_hash` et `type=recovery`): consomme le lien
 * de recuperation du mot de passe.
 *
 * Audit securite du 2026-12-13 (L4-B5): le lien etait consomme par un simple
 * GET. Un analyseur de liens de messagerie pouvait le griller, et un attaquant
 * pouvait envoyer le lien de SON compte a une victime, connectee d'un clic au
 * compte de l'attaquant. Desormais le GET n'ouvre que la page /auth/recovery,
 * dont le bouton "Continuer" poste ici: seule une decision de la personne
 * consomme le lien.
 */
export async function POST(request: Request) {
  const origin = new URL(request.url).origin;

  const originErr = verifyOrigin(request);
  if (originErr) return originErr;

  // Limite par IP (audit 2026-12-13, B-2): limiteur existant fail-closed de
  // /api/activation (meme role, lien d'un courriel), cle prefixee pour un
  // budget separe. Refus: meme ecran qu'un lien invalide, un nouveau lien
  // se demande depuis "mot de passe oublie".
  const { success: allowed } = await invitationAcceptLimiter.check(
    `recovery:${getClientIp(request)}`,
  );
  if (!allowed) {
    return NextResponse.redirect(`${origin}/reset-password?error=invalid_token`, 303);
  }

  const form = await request.formData().catch(() => null);
  const tokenHash = form?.get('token_hash');
  const type = form?.get('type');
  if (
    typeof tokenHash !== 'string' ||
    tokenHash === '' ||
    tokenHash.length > TOKEN_HASH_MAX ||
    type !== 'recovery'
  ) {
    return NextResponse.redirect(`${origin}/reset-password?error=invalid_token`, 303);
  }

  const supabase = await createClient();
  const { data: recoveryData, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: 'recovery',
  });

  if (error) {
    logger.error('Recovery token verification failed', {
      errorMessage: error.message,
      errorCode: error.code,
    });
    return NextResponse.redirect(`${origin}/reset-password?error=invalid_token`, 303);
  }

  if (!(await markRecoveryOrCloseSession(supabase, recoveryData?.user?.id))) {
    return NextResponse.redirect(`${origin}/reset-password?error=invalid_token`, 303);
  }
  // 303: la page de reinitialisation est ouverte en GET apres le POST.
  return NextResponse.redirect(`${origin}/reset-password`, 303);
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const tokenHash = requestUrl.searchParams.get('token_hash');
  const type = requestUrl.searchParams.get('type');

  // Lien de recuperation (courriel "mot de passe oublie"): le GET ne consomme
  // RIEN, il ouvre la page intermediaire dont le bouton poste vers POST
  // ci-dessus (audit securite du 2026-12-13, L4-B5). Les liens deja envoyes,
  // qui pointent ici, restent valables. Le jeton passe dans le FRAGMENT
  // (#t=, jamais envoye a un serveur ni journalise), comme /auth/activation
  // (audit du 2026-12-13, M-1 et I-1).
  if (tokenHash && type === 'recovery') {
    const page = new URL('/auth/recovery', requestUrl.origin);
    page.hash = `t=${encodeURIComponent(tokenHash)}`;
    return NextResponse.redirect(page, 303);
  }

  if (code) {
    const supabase = await createClient();

    const {
      data: { session },
      error,
    } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      logger.error('OAuth callback - exchangeCodeForSession failed', {
        errorMessage: error.message,
        errorCode: error.code,
        errorStatus: error.status,
        origin: requestUrl.origin,
        hasCode: !!code,
      });
      // B66: le message brut de GoTrue reste au journal, jamais dans l'URL.
      return clearInviteIntent(
        NextResponse.redirect(`${requestUrl.origin}/login?error=oauth_failed`),
      );
    }

    // No recovery branch here on purpose: every reset link the app sends uses
    // token_hash (handled above, the token type is checked by Supabase). A
    // `?type=recovery` added by hand to an OAuth/PKCE URL must not mark the
    // account as being in a password reset (CodeQL js/user-controlled-bypass, 2026-11-20).
    if (session?.user) {
      // Check if user already has a tenant (existing user login). Fetch ALL rows:
      // a multi-tenant owner has several, and .single() would error -> wrongly fall
      // through to the new-user branch and create a duplicate tenant.
      const { data: existingAdminRows, error: adminRowsError } = await supabase
        .from('admin_users')
        .select(
          'id, tenant_id, is_super_admin, postes, is_active, deleted_at, tenants(slug, onboarding_completed, created_at, deleted_at)',
        )
        .eq('user_id', session.user.id);

      // A transient DB error must NOT fall through to the new-user branch below:
      // that would create a duplicate tenant for an existing user.
      if (adminRowsError) {
        logger.error('OAuth callback - failed to fetch admin_users', {
          userId: session.user.id,
          errorMessage: adminRowsError.message,
          errorCode: adminRowsError.code,
        });
        return clearInviteIntent(
          NextResponse.redirect(`${requestUrl.origin}/login?error=oauth_failed&reason=db_error`),
        );
      }

      if (existingAdminRows && existingAdminRows.length > 0) {
        // Deterministic pick for login tracking: most recent unfinished tenant.
        const pickIndex = pickOnboardingTenantIndex(
          existingAdminRows.map((row) => {
            const t = Array.isArray(row.tenants) ? row.tenants[0] : row.tenants;
            return {
              onboardingCompleted: !!(t as { onboarding_completed?: boolean } | null)
                ?.onboarding_completed,
              createdAt: (t as { created_at?: string } | null)?.created_at ?? null,
            };
          }),
        );
        const existingAdmin = existingAdminRows[pickIndex];

        // Track login: update last_login_at, increment login_count, create session
        try {
          const userAgent = request.headers.get('user-agent') || '';
          const forwardedFor = request.headers.get('x-forwarded-for');
          const ipAddress = forwardedFor?.split(',')[0]?.trim() || 'unknown';

          await Promise.all([
            supabase.rpc('increment_login_count', { admin_user_id: existingAdmin.id }),
            supabase.from('user_sessions').insert({
              user_id: existingAdmin.id,
              tenant_id: existingAdmin.tenant_id,
              login_type: 'web',
              ip_address: ipAddress,
              user_agent: userAgent,
            }),
          ]);
        } catch (loginTrackError) {
          logger.warn('Failed to track login', { error: String(loginTrackError) });
        }

        // Meme regle de destination que la connexion par mot de passe (voir
        // `postLoginDestination`): super-admin plateforme -> console, owner ->
        // annuaire de ses etablissements (ou reprise d'onboarding), tout autre
        // role -> l'espace de son etablissement. Avant, cette branche envoyait
        // TOUT LE MONDE sur `/admin/tenants`, qui refuse les non-proprietaires.
        //
        // Double authentification (audit K6.13): un compte avec facteur verifie
        // sort de l'echange OAuth en session aal1 et passe d'abord par
        // /auth/mfa, qui garde la destination dans `next`.
        const destination = postLoginDestination(mapMembershipRows(existingAdminRows));
        const response = NextResponse.redirect(
          hasVerifiedFactor(session.user)
            ? `${requestUrl.origin}/auth/mfa?next=${encodeURIComponent(destination)}`
            : `${requestUrl.origin}${destination}`,
        );

        // Alerte "nouvelle connexion" si l'appareil est inconnu (audit Q19).
        // Meilleur effort: ne leve jamais, l'e-mail part apres la reponse.
        const provider = session.user.app_metadata?.provider;
        const cookieAppareil = await traiterConnexionReussie({
          supabase,
          userId: session.user.id,
          email: session.user.email,
          compteCreeLe: session.user.created_at,
          cookieAppareil: cookieAppareilDeLaRequete(request),
          methode: provider === 'google' ? 'google' : 'autre',
        });
        if (cookieAppareil) {
          response.cookies.set(APPAREIL_CONNU_COOKIE, cookieAppareil, optionsCookieAppareil());
        }
        // Lot 4: un compte qui a deja des lignes n'est JAMAIS rattache par le
        // callback (constat H3). Il suit son chemin normal (double
        // authentification, suivi, alerte), puis rouvre le lien et clique.
        return clearInviteIntent(response);
      }

      // Lot 4 (conception A.3 point 3): compte NEUF (aucune ligne de membre)
      // venu d'un lien d'invitation, cookie signe valide -> ecran de
      // confirmation, au lieu de lui creer un restaurant. Rien n'est accepte
      // ici: l'employe clique "Rejoindre" sur un ecran qui montre le
      // restaurant, ses postes et son compte. Adresse fixe, aucune redirection
      // libre.
      if (readInviteIntent(request)) {
        return NextResponse.redirect(`${requestUrl.origin}/auth/accept-invite?suite=google`);
      }

      // User has no tenant - create one directly in-process.
      // The session was just established via exchangeCodeForSession, so we trust
      // session.user here. A loopback fetch to an API route (the former
      // /api/signup-oauth, now removed) cannot work: it forwards no
      // Origin/Referer (CSRF 403) and no auth cookies (getUser 401).
      // B18: aucun lien n'envoie `plan` ni `restaurant_name` (useAuthForm ne
      // passe que /auth/callback): l'inscription Google part toujours de la
      // formule de depart et d'un nom provisoire, modifie a l'onboarding.
      const signupPlan = 'starter';
      const signupName = 'Mon Établissement';

      try {
        const adminSupabase = createAdminClient();
        const signupService = createSignupService(adminSupabase);

        await signupService.completeOAuthSignup({
          userId: session.user.id,
          email: session.user.email ?? '',
          restaurantName: signupName,
          plan: signupPlan,
        });

        return clearInviteIntent(NextResponse.redirect(`${requestUrl.origin}/onboarding`));
      } catch (signupError) {
        const message =
          signupError instanceof ServiceError ? signupError.message : 'Erreur création compte';
        // Duplicate/existing-user case: log softly, otherwise treat as a real error.
        if (message.includes('already') || message.includes('existe')) {
          logger.warn('OAuth user exists but has no tenant - redirecting to signup', {
            userId: session.user.id,
            emailHash: session.user.email ? hashEmail(session.user.email) : undefined,
          });
        } else {
          logger.error('OAuth signup failed', { error: message });
        }
        // B17: /signup n'affiche aucun bandeau d'erreur venu de l'URL (ni une
        // phrase libre): l'echec restait muet. /login affiche `oauth_failed`.
        return clearInviteIntent(
          NextResponse.redirect(`${requestUrl.origin}/login?error=oauth_failed`),
        );
      }
    }
  }

  // Default redirect to login
  return clearInviteIntent(NextResponse.redirect(`${requestUrl.origin}/login`));
}

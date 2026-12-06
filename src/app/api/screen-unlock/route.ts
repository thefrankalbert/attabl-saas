import { NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { logger } from '@/lib/logger';
import { unlockSchema } from '@/lib/validations/auth.schema';
import {
  loginAdresseLimiter,
  loginPaireLimiter,
  getClientIpBrute,
  grouperAdresse,
  cleCompte,
  minutesAvantLiberation,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { cookieAppareilDeLaRequete } from '@/lib/auth/appareil-connu';
import { decisionCompte } from '@/lib/auth/limites-connexion';
import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';

/**
 * Deverrouillage de l'ecran (mode mot de passe). Avant, le navigateur appelait
 * Supabase directement: aucune limite de l'application, et ce
 * `signInWithPassword` REMPLACAIT la session aal2 en cours par une session aal1
 * (test d'intrusion super administrateur, F1).
 *
 * Ici: session obligatoire (l'adresse vient de la session, jamais du corps),
 * memes limites que /api/login, puis le mot de passe est verifie par un client
 * SANS persistance ni cookie. La session de test que cela ouvre est revoquee
 * aussitot avec `scope: 'local'` (surtout pas `global`, qui fermerait aussi la
 * session aal2 de l'utilisateur): la session en cours n'est jamais remplacee.
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const t = await getTranslations('errors');
    const refus = (reset: number) =>
      NextResponse.json(
        { error: t('rateLimitedMinutes', { minutes: minutesAvantLiberation(reset) }) },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(60, minutesAvantLiberation(reset) * 60)) },
        },
      );

    const adresse = grouperAdresse(getClientIpBrute(request));
    const etatAdresse = await loginAdresseLimiter.check(adresse);
    if (!etatAdresse.success) return refus(etatAdresse.reset);

    const sessionClient = await createClient();
    const {
      data: { user },
      error: userError,
    } = await sessionClient.auth.getUser();
    if (userError || !user?.email) {
      return NextResponse.json({ error: t('notAuthenticated') }, { status: 401 });
    }

    // Double authentification: un compte qui a un facteur ne deverrouille qu'en aal2.
    if (!(await isMfaSatisfied(sessionClient, user))) {
      return NextResponse.json(
        { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
        { status: 403 },
      );
    }

    const body: unknown = await request.json().catch(() => undefined);
    const parsed = unlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: t('invalidLoginFields') }, { status: 400 });
    }

    const compte = cleCompte(user.email);
    const etatPaire = await loginPaireLimiter.check(`${compte}:${adresse}`);
    if (!etatPaire.success) return refus(etatPaire.reset);

    const decision = await decisionCompte(user.email, cookieAppareilDeLaRequete(request));
    if (!decision.autorise) {
      if (decision.motif === 'appareil') return refus(decision.reset);
      return NextResponse.json({ error: t('loginRestricted') }, { status: 429 });
    }

    const verifieur = createStatelessClient();
    const { error: authError } = await verifieur.auth.signInWithPassword({
      email: user.email,
      password: parsed.data.password,
      ...(parsed.data.captchaToken ? { options: { captchaToken: parsed.data.captchaToken } } : {}),
    });
    if (authError) {
      const code = (authError as { code?: string }).code;
      if (code === 'invalid_credentials') {
        return NextResponse.json({ error: t('invalidCredentials') }, { status: 401 });
      }
      logger.error('Screen unlock failed', authError);
      return NextResponse.json({ error: t('loginError') }, { status: 401 });
    }

    // Revoque la session de test, et elle seule.
    const { error: signOutError } = await verifieur.auth.signOut({ scope: 'local' });
    if (signOutError) {
      logger.warn('Screen unlock: test session not revoked', { name: signOutError.name });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error('Screen unlock route error', error);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

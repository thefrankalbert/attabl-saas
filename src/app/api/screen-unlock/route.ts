import { NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { logger } from '@/lib/logger';
import { unlockSchema } from '@/lib/validations/auth.schema';
import {
  unlockSessionLimiter,
  unlockCompteLimiter,
  minutesAvantLiberation,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { isMfaSatisfied, MFA_REQUIRED_CODE } from '@/lib/auth/mfa-assurance';

/**
 * Deverrouillage de l'ecran (mode mot de passe). Avant, le navigateur appelait
 * Supabase directement: aucune limite de l'application, et ce
 * `signInWithPassword` REMPLACAIT la session aal2 en cours par une session aal1
 * (test d'intrusion super administrateur, F1).
 *
 * Ici: session obligatoire (l'adresse vient de la session, jamais du corps), un
 * budget PROPRE au deverrouillage (par session puis par compte, aucun budget de
 * connexion consomme: un ecran de caisse se deverrouille plusieurs fois par
 * heure), puis le mot de passe est verifie par un client SANS persistance ni
 * cookie. La session de test que cela ouvre est revoquee aussitot avec
 * `scope: 'local'` (surtout pas `global`, qui fermerait aussi la session aal2).
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const t = await getTranslations('errors');
    const sessionExpiree = () =>
      NextResponse.json({ error: t('notAuthenticated'), code: 'session_expiree' }, { status: 401 });

    const sessionClient = await createClient();
    const {
      data: { user },
      error: userError,
    } = await sessionClient.auth.getUser();
    if (userError || !user?.email) return sessionExpiree();

    // Double authentification: un compte qui a un facteur ne deverrouille qu'en aal2.
    if (!(await isMfaSatisfied(sessionClient, user))) {
      return NextResponse.json(
        { error: t('mfaRequired'), code: MFA_REQUIRED_CODE },
        { status: 403 },
      );
    }

    // Identifiant de session lu dans le jeton verifie (jamais dans le corps).
    const { data: claimsData } = await sessionClient.auth.getClaims();
    const sessionId = claimsData?.claims?.session_id;
    if (typeof sessionId !== 'string' || sessionId === '') return sessionExpiree();

    const body: unknown = await request.json().catch(() => undefined);
    const parsed = unlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: t('invalidLoginFields') }, { status: 400 });
    }

    const refus = (reset: number) =>
      NextResponse.json(
        { error: t('rateLimitedMinutes', { minutes: minutesAvantLiberation(reset) }) },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(60, minutesAvantLiberation(reset) * 60)) },
        },
      );
    const parSession = await unlockSessionLimiter.check(`${user.id}:${sessionId}`);
    if (!parSession.success) return refus(parSession.reset);
    const parCompte = await unlockCompteLimiter.check(user.id);
    if (!parCompte.success) return refus(parCompte.reset);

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
      if (code === 'captcha_failed') {
        return NextResponse.json({ error: t('captchaFailed'), code }, { status: 400 });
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

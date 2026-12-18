import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/logger';
import { isMfaLevelSatisfied, MFA_REQUIRED_CODE } from '@/lib/auth/mfa-assurance';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  currentSessionId,
  passwordStepGrantsSession,
  pendingPasswordStep,
  setPasswordStep,
} from '@/lib/auth/password-step';
import { verifyOrigin } from '@/lib/csrf';
import { forgotPasswordAdresseLimiter, getClientIp } from '@/lib/rate-limit';
import { resetPasswordSubmitSchema } from '@/lib/validations/auth.schema';
import { recoveryEmailMatches } from '@/lib/auth/recovery-email';
import { weakPasswordRefusal } from '@/lib/auth/weak-password';
async function clearFlag(userId: string): Promise<boolean> {
  try {
    return await setPasswordStep(createAdminClient(), userId, null);
  } catch {
    return false;
  }
}

/**
 * POST /api/reset-password (A-06)
 *
 * Le changement de mot de passe de la page de reinitialisation passe par le
 * serveur, qui exige TROIS choses que le navigateur seul ne peut pas garantir:
 *  1. une session authentifiee (`getUser()`, jamais `getSession()`);
 *  2. le drapeau serveur `app_metadata.password_step`, pose par /auth/callback
 *     apres la verification d'un jeton de recuperation: une session ordinaire ne
 *     suffit pas. Lu sur `getUser()`, jamais dans un cookie;
 *  3. l'adresse du compte, retapee par la personne. Si elle ne correspond pas, le
 *     lien n'etait pas le sien (lien d'un autre compte envoye a une victime): on
 *     deconnecte localement et on ne change rien.
 *
 * Mode activation (client cree par la console super admin, decision D3): le
 * drapeau `password_step = activation` (pose par POST /api/activation) dispense
 * de retaper l'adresse: un lien d'activation ne peut etre fabrique que par un
 * super administrateur aal2. Une session sans drapeau reste refusee.
 * Apres le changement le drapeau est retire (succes seulement) et les autres
 * sessions du compte sont fermees.
 *
 * Codes de refus: NO_RECOVERY (401/403), MFA_REQUIRED (403), EMAIL_MISMATCH (403),
 * SAME_PASSWORD (400).
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const { success: allowed } = await forgotPasswordAdresseLimiter.check(
      `reset-submit:${getClientIp(request)}`,
    );
    if (!allowed) {
      return NextResponse.json({ code: 'RATE_LIMITED' }, { status: 429 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'INVALID' }, { status: 400 });
    }
    const parsed = resetPasswordSubmitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: 'INVALID', error: parsed.error.issues[0]?.message },
        { status: 400 },
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ code: 'NO_RECOVERY' }, { status: 401 });
    }

    // Double authentification: un compte qui a un facteur ne change son mot de
    // passe qu'en aal2. La page renvoie vers /auth/mfa puis revient ici.
    if (!(await isMfaLevelSatisfied(supabase, user))) {
      return NextResponse.json({ code: MFA_REQUIRED_CODE }, { status: 403 });
    }

    // Etat serveur (app_metadata.password_step, lu sur getUser()), pas un cookie:
    // `recovery` (lien "mot de passe oublie") ou `activation` (client cree par la console).
    const step = pendingPasswordStep(user);
    if (!step) {
      return NextResponse.json({ code: 'NO_RECOVERY' }, { status: 403 });
    }
    // Le drapeau vaut pour la session qui a consomme le lien, pendant 1 h: une
    // autre session du compte, ou un drapeau perime ou ancien, est refusee (un
    // nouveau lien "mot de passe oublie" le remplace).
    if (!passwordStepGrantsSession(user, await currentSessionId(supabase))) {
      return NextResponse.json({ code: 'NO_RECOVERY' }, { status: 403 });
    }
    const isActivation = step === 'activation';

    if (!isActivation) {
      // Recuperation: l'adresse retapee est obligatoire.
      if (!parsed.data.accountEmail) {
        return NextResponse.json({ code: 'INVALID' }, { status: 400 });
      }
      if (!recoveryEmailMatches(parsed.data.accountEmail, user.email)) {
        await supabase.auth.signOut({ scope: 'local' });
        return NextResponse.json({ code: 'EMAIL_MISMATCH' }, { status: 403 });
      }
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });
    if (updateError) {
      const code = (updateError as { code?: string }).code;
      const weak = weakPasswordRefusal(updateError as { code?: string; reasons?: unknown });
      if (weak) logger.warn('Password update refused', { code, pwned: weak.pwned });
      else logger.error('Password update failed', { error: updateError.message, code });
      if (code === 'same_password') {
        // Nouvelle tentative apres un retrait du drapeau en echec: le mot de passe
        // est deja celui-ci, il ne reste qu'a lever le drapeau.
        if (await clearFlag(user.id)) return NextResponse.json({ success: true });
        return NextResponse.json({ code: 'SAME_PASSWORD' }, { status: 400 });
      }
      if (weak) {
        return NextResponse.json({ code: 'WEAK_PASSWORD', pwned: weak.pwned }, { status: 400 });
      }
      return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
    }

    // Une session volee ne doit pas survivre a la reinitialisation: on ferme
    // toutes les AUTRES sessions du compte (celle-ci reste ouverte). Le mot de
    // passe est deja change: un echec ici est journalise, pas renvoye.
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
    if (signOutError) {
      logger.error('Closing other sessions after password reset failed', {
        error: signOutError.message,
      });
    }

    // Mot de passe change: on leve le drapeau (SEULEMENT en cas de succes).
    if (!(await clearFlag(user.id))) {
      logger.error('Password step flag not cleared after password change', { userId: user.id });
      return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    logger.error('Reset password error', err);
    return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
  }
}

import { createStatelessClient } from '@/lib/supabase/stateless';

/**
 * Verifie le mot de passe d'un compte SANS toucher a la session en cours.
 *
 * Extrait du deverrouillage de l'ecran (test d'intrusion super administrateur,
 * F1) pour etre reutilise tel quel par la fermeture d'un restaurant ou d'un
 * compte (audit securite du 2026-12-13, L2-B6). Le mot de passe est teste par
 * un client SANS persistance ni cookie; la session de test que cela ouvre est
 * revoquee aussitot avec `scope: 'local'` (surtout pas `global`, qui fermerait
 * aussi la session aal2 de l'utilisateur).
 *
 * L'adresse vient TOUJOURS de la session verifiee par l'appelant, jamais du
 * corps de la requete. Le jeton Turnstile est transmis au serveur Auth quand le
 * captcha de Supabase Auth est actif.
 */

export type PasswordCheck =
  | { ok: true; signOutError?: { name: string } }
  | { ok: false; code: 'invalid_credentials' | 'captcha_failed' | 'error'; cause?: unknown };

export async function verifyAccountPassword(input: {
  email: string;
  password: string;
  captchaToken?: string;
}): Promise<PasswordCheck> {
  const verifieur = createStatelessClient();
  const { error: authError } = await verifieur.auth.signInWithPassword({
    email: input.email,
    password: input.password,
    ...(input.captchaToken ? { options: { captchaToken: input.captchaToken } } : {}),
  });
  if (authError) {
    const code = (authError as { code?: string }).code;
    if (code === 'invalid_credentials' || code === 'captcha_failed') return { ok: false, code };
    return { ok: false, code: 'error', cause: authError };
  }

  // Revoque la session de test, et elle seule.
  const { error: signOutError } = await verifieur.auth.signOut({ scope: 'local' });
  return signOutError ? { ok: true, signOutError: { name: signOutError.name } } : { ok: true };
}

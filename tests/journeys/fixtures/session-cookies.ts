import { createClient, type Session } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { journeyEnv } from './env';
import type { Persona } from './personas';

export interface SessionCookies {
  cookies: Array<Record<string, unknown>>;
  origins: [];
}

/**
 * Session du proprietaire posee en cookies, sans passer par /api/login (qui
 * exige Turnstile et une limite de debit Redis, absents d'un build de
 * production local). Les cookies sont produits par @supabase/ssr lui-meme:
 * meme nom, meme decoupage, meme encodage que ceux de l'application.
 */
export async function sessionProprietaire(owner: Persona): Promise<SessionCookies> {
  const url = journeyEnv.supabaseUrl;
  const anon = journeyEnv.supabaseAnonKey;
  const sb = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({
    email: owner.email ?? '',
    password: owner.password ?? '',
  });
  if (error || !data.session) throw new Error(`connexion proprietaire: ${error?.message}`);
  return cookiesDeSession(data.session);
}

/** Une session Supabase deja ouverte (aal2 comprise), posee en cookies de l'app. */
export async function cookiesDeSession(session: Session): Promise<SessionCookies> {
  const poses: Array<{ name: string; value: string }> = [];
  const ssr = createServerClient(journeyEnv.supabaseUrl, journeyEnv.supabaseAnonKey, {
    cookies: {
      getAll: () => [],
      setAll: (c) => {
        for (const { name, value } of c) poses.push({ name, value });
      },
    },
  });
  await ssr.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  const host = new URL(journeyEnv.baseURL).hostname;
  return {
    cookies: poses.map(({ name, value }) => ({
      name,
      value,
      domain: host,
      path: '/',
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    })),
    origins: [],
  };
}

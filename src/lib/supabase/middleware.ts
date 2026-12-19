import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';

// Type pour le retour de createMiddlewareClient
interface MiddlewareClientResult {
  response: NextResponse;
  supabase: SupabaseClient;
}

// KNOWN LIMITATION: Logout in one tab may not immediately invalidate
// other tabs. The middleware refreshes the session cookie on each request,
// so the other tab will be logged out on its next navigation/API call.
// For immediate cross-tab sync, consider adding Supabase onAuthStateChange
// listener in a client-side provider.
export async function createMiddlewareClient(
  request: NextRequest,
): Promise<MiddlewareClientResult> {
  // Accumuler tous les cookies modifiés pour les appliquer à la response finale
  const cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }> = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_APP_DOMAIN) {
            options.domain = `.${process.env.NEXT_PUBLIC_APP_DOMAIN}`;
            // 'lax' (not 'strict') so the OAuth callback navigation from Google/Supabase
            // carries the auth cookies; 'strict' would break exchangeCodeForSession.
            options.sameSite = 'lax';
          }
          // Audit L2-B1: meme regle que server.ts, `Secure` en production (HTTPS seul).
          // Pas de HttpOnly: le client navigateur (`createBrowserClient`) lit ces
          // cookies pour connaitre la session; le forcer couperait l'auth cote client.
          if (process.env.NODE_ENV === 'production') options.secure = true;
          // Mettre à jour le cookie sur la request (pour les lectures suivantes)
          request.cookies.set({ name, value, ...options });
          // Accumuler pour la response finale
          cookiesToSet.push({ name, value, options });
        },
        remove(name: string, options: CookieOptions) {
          // Meme domaine que set(), sinon le cookie pose sur `.attabl.com` survit.
          if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_APP_DOMAIN) {
            options.domain = `.${process.env.NEXT_PUBLIC_APP_DOMAIN}`;
          }
          if (process.env.NODE_ENV === 'production') options.secure = true;
          request.cookies.set({ name, value: '', ...options });
          cookiesToSet.push({ name, value: '', options });
        },
      },
    },
  );

  // Rafraîchir la session
  await supabase.auth.getUser();

  // Créer la response UNE SEULE FOIS avec les headers de la request
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Appliquer TOUS les cookies accumulés sur la response finale
  cookiesToSet.forEach(({ name, value, options }) => {
    response.cookies.set({ name, value, ...options });
  });

  return { response, supabase };
}

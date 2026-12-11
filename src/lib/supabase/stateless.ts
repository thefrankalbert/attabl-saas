import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Client Supabase SANS etat: cle anonyme, aucune persistance, aucun cookie,
 * aucun rafraichissement. Sert a verifier un mot de passe sans toucher a la
 * session du navigateur (deverrouillage de l'ecran, test d'intrusion
 * super administrateur F1). Jamais la cle service_role.
 */
export function createStatelessClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

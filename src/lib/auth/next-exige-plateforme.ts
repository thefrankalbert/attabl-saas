import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Vrai si la destination `next` de /auth/mfa exige la preuve de plateforme
 * (code TOTP de moins de 12 h) : la console et le Command Center, ou l'espace
 * d'un restaurant dont le compte n'est PAS membre vivant (acces en proprietaire
 * virtuel). Un super administrateur membre direct de la destination n'a pas a
 * resaisir de code pour y entrer.
 *
 * `next` est deja filtre (chemin interne). Une erreur de lecture de
 * l'appartenance compte comme "non membre" (la boite de code s'ouvre, sans risque).
 */
const SITE_ADMIN = /^\/sites\/([^/?#]+)\/admin(?:[/?#]|$)/;

export async function nextExigePreuvePlateforme(
  supabase: Pick<SupabaseClient, 'from'>,
  userId: string,
  next: string,
): Promise<boolean> {
  if (/^\/admin\/(?:platform|tenants)(?:[/?#]|$)/.test(next)) return true;

  const slug = SITE_ADMIN.exec(next)?.[1];
  if (!slug) return false;

  const { data, error } = await supabase
    .from('admin_users')
    .select('id, tenants!inner(slug)')
    .eq('user_id', userId)
    .eq('tenants.slug', slug)
    .eq('is_active', true)
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle();
  return Boolean(error) || !data;
}

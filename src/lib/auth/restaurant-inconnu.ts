import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/get-session';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { RESTAURANT_UNKNOWN_CODE } from '@/lib/offline/outbox-replay';

/**
 * Refus quand rien ne dit de quel restaurant vient le geste. 409 et code: la
 * file hors ligne garde l'entree, une page du restaurant l'enverra.
 */
export function restaurantUnknownResponse(
  error = "Restaurant non identifié. Ouvrez la caisse du restaurant, puis réessayez : rien n'a été enregistré.",
): NextResponse {
  return NextResponse.json({ error, code: RESTAURANT_UNKNOWN_CODE }, { status: 409 });
}

/**
 * A appeler AVANT `getAuthenticatedUserWithTenant` sur une route que la file
 * hors ligne rejoue. Sans restaurant dans la requete, cette garde prend
 * l'appartenance la plus ancienne: une vente du restaurant B y etait jugee
 * comme une vente du restaurant A, refusee pour de bon et sortie de la file.
 *
 * Une seule appartenance: aucun doute, on laisse passer. Lecture en echec:
 * 503, l'entree reste en file.
 */
export async function refuseUnknownRestaurant(headers: Headers): Promise<NextResponse | null> {
  if (readTenantSlug(headers).slug) return null;
  // Leve AuthError sans session ou sans double verification, comme la garde
  // qui suit : la route y repond deja.
  const { user, supabase } = await getAuthenticatedUser();
  const { data, error } = await supabase
    .from('admin_users')
    .select('tenant_id')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .is('deleted_at', null)
    .limit(2);
  if (error) {
    return NextResponse.json(
      { error: 'Service momentanément indisponible, nouvel essai automatique' },
      { status: 503 },
    );
  }
  return (data?.length ?? 0) > 1 ? restaurantUnknownResponse() : null;
}

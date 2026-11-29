import type { SupabaseClient } from '@supabase/supabase-js';
import { getDayStartInZone } from '@/lib/timezones';

/**
 * Journee de SERVICE du restaurant (lot 2 des roles, decision 7) : elle
 * commence a l'heure reglee par le restaurant (06:00 par defaut), pas a minuit.
 * Un bar ouvert jusqu'a 4 h garde toute sa soiree dans la meme journee.
 *
 * UNE source : la fonction `get_restaurant_day_start` de la base, lisible par
 * tout membre actif. Chaque ecran avait son "aujourd'hui" (minuit de la
 * tablette pour la cuisine, minuit du restaurant pour "Mes ventes", la journee
 * de service pour la caisse) : le meme restaurant affichait trois journees.
 *
 * `null` si la base ne repond pas : l'appelant garde alors minuit du restaurant.
 */
export async function fetchRestaurantDayStart(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<Date | null> {
  const { data, error } = await supabase.rpc('get_restaurant_day_start', {
    p_tenant_id: tenantId,
  });
  if (error || typeof data !== 'string') return null;
  const at = new Date(data);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Heure de bascule, en millisecondes apres minuit du restaurant. */
export function serviceDayOffsetMs(dayStart: Date, timezone: string): number {
  return dayStart.getTime() - getDayStartInZone(timezone, 0, dayStart).getTime();
}

/** La bascule du restaurant, lue en base ; 0 (minuit) si la base ne repond pas. */
export async function fetchServiceDayOffsetMs(
  supabase: SupabaseClient,
  tenantId: string,
  timezone: string,
): Promise<number> {
  const start = await fetchRestaurantDayStart(supabase, tenantId);
  return start ? serviceDayOffsetMs(start, timezone) : 0;
}

/**
 * Debut de la journee de service, `daysAgo` journees avant celle qui contient
 * `now`. Meme regle que `private.debut_journee_service` en base : le calendrier
 * est lu a "maintenant moins l'heure de bascule", puis la borne est avancee
 * d'autant. Les memes instants fixes sont verifies des deux cotes
 * (service-day.test.ts et lot2_journee_pour_tous_et_garde.test.sql).
 */
// ponytail: l'heure de bascule est ajoutee en duree fixe. Juste dans les pays
// servis (aucun changement d'heure) ; le jour d'un changement d'heure, les
// journees passees seraient decalees d'une heure. La base, elle, calcule en
// heure locale et reste la reference pour la journee en cours.
export function getServiceDayStart(
  timezone: string,
  offsetMs: number,
  daysAgo = 0,
  now = new Date(),
): Date {
  const shifted = new Date(now.getTime() - offsetMs);
  return new Date(getDayStartInZone(timezone, daysAgo, shifted).getTime() + offsetMs);
}

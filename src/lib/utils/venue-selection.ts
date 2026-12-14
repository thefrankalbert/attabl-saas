export interface VenueChoice {
  id: string;
  name: string;
  created_at: string;
}

/** Stable venue order used by the admin: oldest first, then by name. */
export function sortVenues<T extends VenueChoice>(venues: T[]): T[] {
  return venues.toSorted(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name),
  );
}

/**
 * Resolves the venue to manage from the `?venue=` param. The param is only
 * honoured when it is one of the tenant's own venues; anything else (foreign
 * id, garbage, array, missing) falls back to the first venue in stable order.
 */
export function resolveSelectedVenue<T extends VenueChoice>(
  venues: T[],
  param: string | string[] | undefined,
): T | undefined {
  const sorted = sortVenues(venues);
  const wanted = typeof param === 'string' ? param : undefined;
  return sorted.find((v) => v.id === wanted) ?? sorted[0];
}

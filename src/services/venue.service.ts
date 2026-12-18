import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveSelectedVenue, sortVenues, type VenueChoice } from '@/lib/utils/venue-selection';
import { ServiceError } from './errors';

export interface VenueSelection {
  /** The tenant's active venues, oldest first. */
  venues: VenueChoice[];
  /** Venue to show: the `?venue=` one when it is the tenant's own, else the default. */
  selected: VenueChoice | undefined;
}

/**
 * Venue choice for the screens that follow ONE venue at a time (Service, QR
 * codes). Only the tenant's own ACTIVE venues are candidates, so a foreign or
 * deactivated venue id in `?venue=` falls back to the stable default.
 */
export function createVenueService(supabase: SupabaseClient) {
  return {
    async selectVenue(
      tenantId: string,
      param: string | string[] | undefined,
    ): Promise<VenueSelection> {
      const { data, error } = await supabase
        .from('venues')
        .select('id, name, created_at')
        .eq('tenant_id', tenantId)
        .eq('is_active', true);
      if (error) throw new ServiceError('Erreur chargement espaces', 'INTERNAL', error);
      const venues = sortVenues((data ?? []) as VenueChoice[]);
      return { venues, selected: resolveSelectedVenue(venues, param) };
    },
  };
}

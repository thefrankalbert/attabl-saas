'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchKitchenOrders, kitchenActiveSince } from '@/lib/kitchen/fetch-kitchen-orders';
import { fetchRestaurantDayStart } from '@/lib/service-day';
import { logger } from '@/lib/logger';
import type { KitchenOrder, KDSZoneFilter } from '@/types/admin.types';

interface UseKitchenCompletedParams {
  supabase: SupabaseClient;
  tenantId: string;
  barDisplayEnabled: boolean;
  zoneFilter: KDSZoneFilter;
  /** Change a chaque rechargement des tickets actifs : la liste se relit alors. */
  reloadKey: unknown;
}

/** Commandes terminees (servies, annulees) de l'ecran cuisine. */
export function useKitchenCompleted({
  supabase,
  tenantId,
  barDisplayEnabled,
  zoneFilter,
  reloadKey,
}: UseKitchenCompletedParams): KitchenOrder[] {
  // Fetch completed orders today (delivered/cancelled)
  const [completedOrders, setCompletedOrders] = useState<KitchenOrder[]>([]);
  const dayStartRef = useRef<{ value: Date | null; readAt: number }>({ value: null, readAt: 0 });
  const loadCompleted = useCallback(async () => {
    try {
      // "Terminees aujourd'hui" = la journee de SERVICE du restaurant, lue en
      // base (meme journee que la caisse et l'accueil). Sans reponse : les 24
      // dernieres heures, jamais minuit de la tablette.
      // Relue au plus toutes les 5 minutes : cette liste se recharge a chaque
      // rafraichissement des tickets (15 secondes).
      if (Date.now() - dayStartRef.current.readAt > 5 * 60 * 1000) {
        dayStartRef.current = {
          value: await fetchRestaurantDayStart(supabase, tenantId),
          readAt: Date.now(),
        };
      }
      const dayStart = dayStartRef.current.value;
      setCompletedOrders(
        await fetchKitchenOrders(supabase, {
          tenantId,
          statuses: ['delivered', 'cancelled'],
          since: dayStart ? dayStart.toISOString() : kitchenActiveSince(),
          ascending: false,
          barDisplayEnabled,
          zoneFilter,
        }),
      );
    } catch (error) {
      // Liste secondaire (historique du jour) : l'echec est journalise, l'ecran
      // garde la liste precedente.
      logger.error('KDS completed loading error', error);
    }
  }, [supabase, tenantId, barDisplayEnabled, zoneFilter]);

  // Reload completed when active orders change (an order just got delivered)
  useEffect(() => {
    loadCompleted();
  }, [loadCompleted, reloadKey]);

  return completedOrders;
}

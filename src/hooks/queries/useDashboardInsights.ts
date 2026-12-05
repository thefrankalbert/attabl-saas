'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { fetchServiceDayOffsetMs } from '@/lib/service-day';
import { dashboardRangeBounds, inclusiveEnd, type DashboardRange } from '@/lib/dashboard/range';
import { fetchDashboardInsights, type DashboardInsights } from '@/lib/dashboard/insights';
import type { MoneyReadLevel } from '@/lib/auth/money-read-level';

export interface UseDashboardInsightsParams {
  tenantId: string;
  /** Fuseau IANA du restaurant. Sans lui, celui de l'appareil. */
  timeZone?: string;
  range: DashboardRange;
  level: MoneyReadLevel;
  canViewRevenue: boolean;
  /** Repartition par categorie: `reports.money` (et le plan l'ouvre). */
  wantCategories: boolean;
  /** Plats les plus commandes: `reports.money` et `reports.menu` (et le plan l'ouvre). */
  wantTopDishes: boolean;
  establishmentType?: string;
  /** Langue de l'interface: le libelle "Autres" est mis en cache avec le resultat. */
  locale: string;
  othersLabel: string;
}

/**
 * Syntheses du tableau de bord (repartition par categorie, plats les plus
 * commandes), lues cote client pour la periode du selecteur. Aucun appel sans
 * droit: `enabled` est faux tant qu'aucune section n'est demandee (l'appelant ne
 * demande que ce que le membre peut lire ET que son plan ouvre).
 */
export function useDashboardInsights({
  tenantId,
  timeZone,
  range,
  level,
  canViewRevenue,
  wantCategories,
  wantTopDishes,
  establishmentType,
  locale,
  othersLabel,
}: UseDashboardInsightsParams) {
  const enabled = !!tenantId && (wantCategories || wantTopDishes);
  return useQuery<DashboardInsights>({
    // Tout ce qui change le resultat est dans la cle: sections demandees, fuseau,
    // type d'etablissement (filtre des boissons) et langue (libelle "Autres").
    queryKey: [
      'dashboard-insights',
      tenantId,
      range,
      level,
      canViewRevenue,
      wantCategories,
      wantTopDishes,
      timeZone ?? null,
      establishmentType ?? null,
      locale,
    ],
    queryFn: async () => {
      const supabase = createClient();
      const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      // Meme periode que les statistiques: journees de SERVICE du restaurant.
      const offset = await fetchServiceDayOffsetMs(supabase, tenantId, zone);
      const { start, endExclusive } = dashboardRangeBounds(range, zone, offset);
      return fetchDashboardInsights(supabase, {
        tenantId,
        startIso: start.toISOString(),
        // Les fonctions de rapport comparent avec `<=`: fin exclue -> fin incluse ICI seulement.
        endIso: inclusiveEnd(endExclusive).toISOString(),
        establishmentType,
        othersLabel,
        wantCategories,
        wantTopDishes,
      });
    },
    enabled,
    staleTime: 2 * 60 * 1000,
  });
}

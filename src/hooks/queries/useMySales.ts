'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';
import { getDateRange } from './useReportData';
import { fetchServiceDayOffsetMs } from '@/lib/service-day';
import type { Period } from '@/components/admin/reports/reports.types';

/** Ce qu'un membre a encaisse par un moyen de paiement (unites mineures). */
interface MySalesMethod {
  method: string;
  count: number;
  /** Net : les remboursements saisis par le membre viennent en moins. */
  amount: number;
}

export interface MySales {
  /** Commandes dont le membre est le serveur (hors annulees). */
  orders: { count: number; amount: number };
  /** Paiements que le membre a saisis, par moyen. */
  collected: MySalesMethod[];
  collectedTotal: number;
}

/**
 * Normalise `get_my_sales` : lignes `(nature, moyen, nombre, montant)`, une
 * ligne `commandes` puis une ligne `encaisse` par moyen.
 */
export function parseMySales(data: unknown): MySales {
  const rows = (Array.isArray(data) ? data : []) as {
    nature: string;
    moyen: string | null;
    nombre: number;
    montant: number;
  }[];
  const ordersRow = rows.find((r) => r.nature === 'commandes');
  const collected = rows
    .filter((r) => r.nature === 'encaisse')
    .map((r) => ({
      method: r.moyen ?? '',
      count: Number(r.nombre) || 0,
      amount: Number(r.montant) || 0,
    }));
  return {
    orders: { count: Number(ordersRow?.nombre) || 0, amount: Number(ordersRow?.montant) || 0 },
    collected,
    collectedTotal: collected.reduce((sum, r) => sum + r.amount, 0),
  };
}

/** "Mes ventes" : droit `reports.own`, verifie par la fonction en base. */
export function useMySales(tenantId: string, period: Period, timezone: string) {
  return useQuery<MySales>({
    queryKey: ['my-sales', tenantId, period, timezone],
    queryFn: async () => {
      const supabase = createClient();
      // "Aujourd'hui" = la journee de SERVICE, comme la liste des commandes du
      // meme caissier : a 01:00, un bar voit toute sa soiree, pas une heure.
      const { startDate, endDate } = getDateRange(
        period,
        timezone,
        await fetchServiceDayOffsetMs(supabase, tenantId, timezone),
      );
      const { data, error } = await supabase.rpc('get_my_sales', {
        p_tenant_id: tenantId,
        p_start: startDate,
        p_end: endDate,
      });
      if (error) {
        logger.error('RPC failure in my sales', error);
        throw error;
      }
      return parseMySales(data);
    },
    enabled: !!tenantId,
    staleTime: 60 * 1000,
  });
}

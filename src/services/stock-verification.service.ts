import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';

/** Deux nuits : une nuit manquee reste couverte par la suivante. */
const FENETRE_MS = 48 * 3600 * 1000;

export type StockAnomalyKind = 'ecart' | 'vente_non_deduite' | 'annulation_sans_retour';

export interface StockVerificationResult {
  ecart: number;
  vente_non_deduite: number;
  annulation_sans_retour: number;
  restaurants: number;
}

interface AnomalyRow {
  tenant_id: string;
  anomalie: StockAnomalyKind;
  objet: string;
}

/**
 * Verificateur de nuit du stock (cas 29). Lecture seule, tous les
 * restaurants : il ne corrige rien, il previent. Une anomalie part dans Sentry
 * (logger.error), comme les autres alertes de la plateforme.
 */
export function createStockVerificationService(supabase: SupabaseClient) {
  return {
    async run(now: Date): Promise<StockVerificationResult> {
      const { data, error } = await supabase.rpc('verifier_registre_stock', {
        p_depuis: new Date(now.getTime() - FENETRE_MS).toISOString(),
      });
      if (error) throw new Error(`verifier_registre_stock: ${error.message}`);

      const rows = (data ?? []) as AnomalyRow[];
      const result: StockVerificationResult = {
        ecart: rows.filter((r) => r.anomalie === 'ecart').length,
        vente_non_deduite: rows.filter((r) => r.anomalie === 'vente_non_deduite').length,
        annulation_sans_retour: rows.filter((r) => r.anomalie === 'annulation_sans_retour').length,
        restaurants: new Set(rows.map((r) => r.tenant_id)).size,
      };

      if (rows.length > 0) {
        // ponytail: 50 objets suffisent pour enqueter; le reste se relit avec la fonction.
        logger.error('Stock: anomalies detectees par le verificateur de nuit', {
          ...result,
          anomalies: rows.slice(0, 50),
        });
      } else {
        logger.info('Stock: verificateur de nuit, aucune anomalie');
      }
      return result;
    },
  };
}

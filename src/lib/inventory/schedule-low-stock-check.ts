import { after } from 'next/server';
import { logger } from '@/lib/logger';

/**
 * Alerte de stock bas apres une ecriture manuelle (perte, ajustement, reception, inventaire),
 * comme apres une vente. Partie apres la reponse : elle ne retarde ni n'annule jamais
 * l'ecriture. `ingredientId` borne l'alerte au produit touche ; absent = tout le stock.
 */
export function scheduleLowStockCheck(tenantId: string, ingredientId?: string): void {
  after(async () => {
    try {
      const { checkAndNotifyLowStock } = await import('@/services/notification.service');
      await checkAndNotifyLowStock(tenantId, ingredientId);
    } catch (err) {
      logger.error('Low-stock check failed after manual stock write', err, { tenantId });
    }
  });
}

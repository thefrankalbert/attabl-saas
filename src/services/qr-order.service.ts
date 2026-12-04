import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';

/**
 * Commandes QR (audit 2026-12-03, decision D5): validation par un serveur et
 * rotation du QR d'une table. Le tenant vient toujours de la session; la base
 * le reverifie (validate_qr_order, politique UPDATE de `tables`).
 */
export function createQrOrderService(supabase: SupabaseClient) {
  return {
    /**
     * Libere une commande "a valider": la cuisine la recoit. Renvoie false si
     * elle l'etait deja (double appui) ou a ete annulee entre-temps.
     */
    async validateQrOrder(orderId: string, tenantId: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('validate_qr_order', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
      });
      if (error) {
        if ((error as { code?: string }).code === '42501') {
          throw new ServiceError(
            'Vous ne pouvez pas valider cette commande',
            'UNAUTHORIZED',
            error,
          );
        }
        throw new ServiceError('Erreur lors de la validation de la commande', 'INTERNAL', error);
      }
      return data === true;
    },

    /**
     * Passe le QR d'une table a la version suivante: l'ancien QR imprime ne
     * permet plus de commander sur place. Ecriture conditionnee a la version
     * lue: deux renouvellements simultanes n'en font qu'un.
     */
    async rotateTableQr(tableId: string, tenantId: string): Promise<number> {
      const { data: table, error: readError } = await supabase
        .from('tables')
        .select('qr_version')
        .eq('id', tableId)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (readError) throw new ServiceError('Erreur de lecture de la table', 'INTERNAL', readError);
      if (!table) throw new ServiceError('Table introuvable', 'NOT_FOUND');

      const current = Number((table as { qr_version: number | null }).qr_version ?? 1);
      const { data: updated, error } = await supabase
        .from('tables')
        .update({ qr_version: current + 1 })
        .eq('id', tableId)
        .eq('tenant_id', tenantId)
        .eq('qr_version', current)
        .select('qr_version');
      if (error) throw new ServiceError('Erreur lors du renouvellement du QR', 'INTERNAL', error);
      if (!updated || updated.length === 0) {
        throw new ServiceError('Le QR vient deja d etre renouvele', 'CONFLICT');
      }
      return current + 1;
    },

    /**
     * Eteint le bandeau "Reimprimez vos QR de table" pour tout le restaurant
     * (proprietaire ou gerant avec `settings.edit`, reverifie en base). Renvoie
     * false si le drapeau etait deja eteint.
     */
    async markQrReprinted(tenantId: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('marquer_qr_reimprimes', {
        p_tenant_id: tenantId,
      });
      if (error) {
        if ((error as { code?: string }).code === '42501') {
          throw new ServiceError(
            'Seuls le proprietaire et le gerant gerent les QR',
            'UNAUTHORIZED',
            error,
          );
        }
        throw new ServiceError('Erreur lors de la mise a jour des QR', 'INTERNAL', error);
      }
      return data === true;
    },
  };
}

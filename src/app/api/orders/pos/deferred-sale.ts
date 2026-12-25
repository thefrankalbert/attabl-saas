import type { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

export interface DeferredSale {
  /** Epoch ms du geste a la caisse, avant la coupure. */
  sold_at: number;
  /** Le client a deja ete servi : rien a preparer, le stock sort quand meme. */
  served: boolean;
  /** Compte qui a fait la vente, dit par la tablette. */
  sold_by?: string;
}

/**
 * Note d'une vente renvoyee a la main apres une coupure. La vente compte dans la
 * journee de l'envoi : la note garde l'heure reelle, au fuseau du restaurant.
 */
export function deferredSaleNote(
  sale: DeferredSale,
  timeZone: string | null,
  seller: string | null = null,
): string {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('fr-FR', {
      timeZone: timeZone || 'Africa/Abidjan',
      ...options,
    }).format(Math.min(sale.sold_at, Date.now()));
  const day = format({ day: '2-digit', month: '2-digit' });
  const time = format({ hour: '2-digit', minute: '2-digit' });
  return `${sale.served ? 'DÉJÀ SERVIE, NE PAS PRÉPARER. ' : ''}Vente du ${day} à ${time}, envoyée plus tard${seller ? `, faite par ${seller}` : ''}`;
}

/** Nom du collegue qui a fait la vente, dans CE restaurant. Illisible : la vente passe sans. */
export async function deferredSeller(
  supabase: ReturnType<typeof createAdminClient>,
  sale: DeferredSale,
  tenantId: string,
  senderId: string,
): Promise<string | null> {
  if (!sale.sold_by || sale.sold_by === senderId) return null;
  const { data, error } = await supabase
    .from('admin_users')
    .select('full_name')
    .eq('user_id', sale.sold_by)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) logger.error('POS order: deferred seller unreadable', error);
  return data?.full_name?.trim() || null;
}

/**
 * Sort de la cuisine une vente deja servie. En echec, la vente reste valable :
 * le ticket reste a l'ecran avec sa note, le personnel le marque servi.
 */
export async function markDeferredSaleServed(
  supabase: ReturnType<typeof createAdminClient>,
  orderId: string,
  tenantId: string,
): Promise<void> {
  const { error } = await supabase
    .from('orders')
    .update({ status: 'delivered', served_at: new Date().toISOString() })
    .eq('id', orderId)
    .eq('tenant_id', tenantId)
    .eq('status', 'pending');
  if (error) logger.error('POS order: deferred sale not marked served', error, { orderId });
}

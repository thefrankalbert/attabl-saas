'use client';

import { useCallback } from 'react';
import { useTimeZone, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { actionGetPaymentSummary } from '@/app/actions/orders';
import { toAdminOrder } from '@/app/sites/[site]/admin/orders/[id]/order-page-props';
import { printReceipt } from '@/lib/printing/receipt';
import { logger } from '@/lib/logger';
import type { Tenant } from '@/types/admin.types';

/** Identifiant fixe : la vente suivante remplace la proposition, sans l'empiler. */
const RECEIPT_TOAST_ID = 'receipt-offer';
const OFFER_MS = 10_000;
/** Derniere vente encaissee : une reponse lente ne propose pas le recu d'avant. */
let lastRequest = 0;

/**
 * Propose le recu juste apres l'encaissement, quel que soit l'etat en cuisine.
 * Tout est charge AVANT d'afficher le bouton : la fenetre s'ouvre dans le geste
 * du caissier, sinon le navigateur la bloque. Sans donnees, rien n'est propose :
 * le recu reste imprimable depuis la fiche de la commande.
 */
export function useOfferReceipt() {
  const t = useTranslations('orders');
  const timeZone = useTimeZone();

  return useCallback(
    async (tenantId: string, orderId: string) => {
      const request = ++lastRequest;
      try {
        const [{ data: row, error }, { summary, error: summaryError }] = await Promise.all([
          createClient()
            .from('orders')
            .select(
              '*, order_items(*), server:admin_users!orders_server_id_fkey(id, full_name), tenant:tenants(name, slug, address, phone, logo_url, primary_color)',
            )
            .eq('id', orderId)
            .eq('tenant_id', tenantId)
            .single(),
          actionGetPaymentSummary(tenantId, orderId),
        ]);
        if (error || !row || !summary) throw new Error(error?.message ?? summaryError);
        if (request !== lastRequest) return;
        const order = toAdminOrder(row);
        const tenant = { ...row.tenant, currency: order.display_currency } as Tenant;
        toast(t('receiptOffer'), {
          id: RECEIPT_TOAST_ID,
          description: order.order_number ? `#${order.order_number}` : undefined,
          duration: OFFER_MS,
          action: {
            label: t('receiptOfferAction'),
            onClick: (event) => {
              if (!printReceipt(order, tenant, summary, timeZone)) {
                // La proposition reste a l'ecran : le caissier peut reessayer.
                event.preventDefault();
                toast.error(t('printWindowBlocked'));
              }
            },
          },
        });
      } catch (err) {
        logger.warn('Receipt offer skipped', { tenantId, orderId, err });
      }
    },
    [t, timeZone],
  );
}

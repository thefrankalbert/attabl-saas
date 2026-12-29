'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import type { PaymentSummary } from '@/services/payment.types';
import { actionGetPaymentSummary, actionUpdateOrderStatus } from '@/app/actions/orders';
import { useToast } from '@/components/ui/use-toast';
import type { Order, OrderStatus, Tenant, CurrencyCode } from '@/types/admin.types';
import { getStatusStyle } from '@/lib/design-tokens';
import { formatCurrency } from '@/lib/utils/currency';
import { formatCurrencyMinor } from '@/lib/utils/money';
import { logger } from '@/lib/logger';
import { printReceipt } from '@/lib/printing/receipt';
import { printInvoice } from '@/lib/printing/invoice-html';
import { printKitchenTicket } from '@/lib/printing/kitchen-ticket';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { usePermissions } from '@/hooks/usePermissions';
import { DISCOUNT_REQ, PAY_REQ, orderStatusRequirement } from '@/lib/admin-roles';

interface UseOrderDetailsParams {
  order: Order;
  onClose: () => void;
  onUpdate: () => void;
  tenant?: Partial<Tenant>;
  currency: CurrencyCode;
}

export function useOrderDetails({
  order,
  onClose,
  onUpdate,
  tenant,
  currency,
}: UseOrderDetailsParams) {
  const [loading, setLoading] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const t = useTranslations('orders');
  const ta = useTranslations('admin');
  const seg = useSegmentTerms();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const { toast } = useToast();
  const { can } = usePermissions();
  // Memes regles que le serveur (lot 3) : encaisser = `orders.pay`, au moins
  // borne (le serveur encaisse le mobile money seulement) ; offrir = "Remise",
  // au moins borne (avec le code d'un responsable). Le chef n'encaisse pas.
  const canPay = can(PAY_REQ);
  const canComp = can(DISCOUNT_REQ);
  const canSetStatus = (status: OrderStatus) => can(orderStatusRequirement(status));
  const isComp = order.payment_status === 'comp';

  // Transactional order/item amounts (total, subtotal, tax, tip, price_at_order)
  // are integer MINOR units -> format with fmt. Catalog prices that still live in
  // MAJOR units (a modifier's menu price) use fmtMajor.
  const fmt = (amount: number) => formatCurrencyMinor(amount, currency);
  const fmtMajor = (amount: number) => formatCurrency(amount, currency);

  const handleStatusUpdate = async (status: OrderStatus, closeWhenServed = true) => {
    setLoading(true);
    try {
      const result = await actionUpdateOrderStatus(order.tenant_id, order.id, status);
      if (result.error) throw new Error(result.error);
      toast({ title: t('statusUpdated') });
      onUpdate();
      if (status === 'delivered' && closeWhenServed) onClose();
    } catch {
      // "Erreur" seul, juste apres un encaissement, laissait croire au paiement rate.
      toast({ title: ta('statusUpdateError'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  /**
   * Le toast ne doit pas MENTIR. Les trois gestes annoncaient "impression
   * lancee" sans regarder le resultat: quand le navigateur bloque la fenetre
   * surgissante - le cas le plus courant - l'utilisateur lit que c'est parti et
   * va chercher le probleme du cote de l'imprimante.
   */
  const annoncerImpression = (lancee: boolean, titreSucces: string) =>
    toast(
      lancee
        ? { title: titreSucces }
        : { title: t('printWindowBlocked'), variant: 'destructive' as const },
    );

  const handlePrintKitchen = () => {
    annoncerImpression(printKitchenTicket(order, { timeZone }), seg.productionTicketPrinted);
  };

  const buildTenantForPrint = (): Tenant =>
    ({
      name: tenant?.name || 'Restaurant',
      slug: tenant?.slug || '',
      address: tenant?.address || '',
      phone: tenant?.phone || '',
      currency: currency,
      logo_url: tenant?.logo_url || '',
      primary_color: tenant?.primary_color || '#18181b',
    }) as Tenant;

  // Meme requete (meme cle) que le panneau de paiement: le registre est deja en
  // cache quand on imprime, donc window.open reste dans le geste de l'utilisateur.
  const {
    data: paymentSummary,
    isError: paymentSummaryFailed,
    isFetching: paymentSummaryFetching,
    error: paymentSummaryError,
  } = useQuery<PaymentSummary | null>({
    queryKey: ['paymentSummary', order.tenant_id, order.id],
    queryFn: async () => {
      const res = await actionGetPaymentSummary(order.tenant_id, order.id);
      if (res.error) throw new Error(res.error);
      return res.summary ?? null;
    },
  });

  useEffect(() => {
    if (paymentSummaryFailed) {
      logger.error('Receipt: payment ledger failed to load', paymentSummaryError, {
        orderId: order.id,
        tenantId: order.tenant_id,
      });
    }
  }, [paymentSummaryFailed, paymentSummaryError, order.id, order.tenant_id]);

  const handlePrintReceipt = () => {
    // Pas de repli silencieux sur le dernier moyen: sans registre, le recu serait
    // faux pour une note payee en plusieurs moyens.
    if (!paymentSummary) {
      toast({ title: t('receiptPaymentsUnavailable'), variant: 'destructive' });
      return;
    }
    annoncerImpression(
      printReceipt(order, buildTenantForPrint(), paymentSummary, timeZone),
      t('clientReceiptPrinted'),
    );
  };

  const handlePrintInvoice = () => {
    // Sans registre a jour, un remboursement partiel manquerait en silence.
    if (!paymentSummary || paymentSummaryFailed || paymentSummaryFetching) {
      toast({ title: t('receiptPaymentsUnavailable'), variant: 'destructive' });
      return;
    }
    annoncerImpression(
      printInvoice(order, buildTenantForPrint(), timeZone, paymentSummary),
      t('invoicePrinted'),
    );
  };

  const displayTotal = order.total || order.total_price || 0;
  const tipAmount = order.tip_amount ?? 0;
  const hasBreakdown =
    (order.subtotal && order.subtotal > 0) || (order.tax_amount && order.tax_amount > 0);

  const serviceLabels: Record<string, string> = {
    dine_in: t('serviceDineIn'),
    takeaway: t('serviceTakeaway'),
    delivery: t('serviceDelivery'),
    room_service: t('serviceRoom'),
  };

  const statusStyle = getStatusStyle(order.status);

  const itemCount = (order.items || []).reduce((sum, i) => sum + i.quantity, 0);

  return {
    loading,
    showPayment,
    setShowPayment,
    canPay,
    canComp,
    isComp,
    fmt,
    fmtMajor,
    canSetStatus,
    handleStatusUpdate,
    handlePrintKitchen,
    handlePrintReceipt,
    handlePrintInvoice,
    displayTotal,
    tipAmount,
    hasBreakdown,
    serviceLabels,
    statusStyle,
    itemCount,
    locale,
  };
}

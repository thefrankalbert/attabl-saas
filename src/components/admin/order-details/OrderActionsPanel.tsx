'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  CreditCardIcon,
  File02Icon,
  PrinterIcon,
  ReceiptTextIcon,
  TaskDone01Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import type { Order, OrderStatus, CurrencyCode } from '@/types/admin.types';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import OrderPaymentPanel from '../OrderPaymentPanel';
import { CancelOrderButton } from './CancelOrderButton';
import { cn } from '@/lib/utils';

const STATUS_BUTTON_KEY = {
  pending: 'statusButtonPending',
  preparing: 'statusButtonPreparing',
  ready: 'statusButtonReady',
} as const;

interface OrderActionsPanelProps {
  order: Order;
  loading: boolean;
  isComp: boolean;
  /** `orders.pay`: sans lui, la commande se marque servie au lieu d'etre encaissee. */
  canPay: boolean;
  canComp: boolean;
  /**
   * Le membre peut-il poser ce statut ? Meme regle que le serveur
   * (`orderStatusRequirement`): "en preparation" et "pret" = `kitchen.track`.
   */
  canSetStatus: (status: OrderStatus) => boolean;
  currency: CurrencyCode;
  onUpdate: () => void;
  onStatusUpdate: (status: OrderStatus) => void;
  onShowPayment: () => void;
  onPrintKitchen: () => void;
  onPrintReceipt: () => void;
  onPrintInvoice: () => void;
}

export function OrderActionsPanel({
  order,
  loading,
  isComp,
  canPay,
  canComp,
  canSetStatus,
  currency,
  onUpdate,
  onStatusUpdate,
  onShowPayment,
  onPrintKitchen,
  onPrintReceipt,
  onPrintInvoice,
}: OrderActionsPanelProps) {
  const t = useTranslations('orders');
  const seg = useSegmentTerms();

  // L'encaissement ne depend pas du service: une commande servie mais impayee
  // doit rester encaissable. Une note payee en partie se solde dans le registre
  // ci-dessous (le bouton rapide ne sait regler qu'une note entiere intacte).
  const paymentStatus = order.payment_status ?? 'pending';
  const open = order.status !== 'delivered' && order.status !== 'cancelled';
  // Un bouton de statut n'est rendu que si le serveur l'acceptera.
  const stepStatuses = (['pending', 'preparing', 'ready'] as const).filter(canSetStatus);
  const canServe = canSetStatus('delivered');
  const showStatusButtons = open && (stepStatuses.length > 0 || canServe);
  // Recu et facture : commande prete, ou argent deja inscrit (qui paie d'avance
  // n'attend pas la cuisine). La facture n'ecrit pas de reste a payer : pour un
  // simple acompte, elle attend que la commande soit prete. Fermee
  // aussi pour une commande annulee ou remboursee en entier : rien a facturer.
  const isReady = order.status === 'ready' || order.status === 'delivered';
  const settled = paymentStatus === 'paid' || paymentStatus === 'refunded';
  const canPrintInvoice =
    (isReady || settled) && order.status !== 'cancelled' && paymentStatus !== 'refunded';
  const canPrintReceipt = isReady || settled || paymentStatus === 'partial';
  const showCheckout =
    !isComp && canPay && order.status !== 'cancelled' && paymentStatus === 'pending';

  return (
    // Audit B129: la colonne ne defile plus seule. Elle suit le defilement de
    // la page (main#main-content), le bas du panneau (paiement, annulation)
    // reste atteignable a 1024x768 sans second conteneur qui defile.
    <div data-testid="order-actions-panel" className="lg:w-56 shrink-0 space-y-3">
      {/* Status Actions */}
      {(showStatusButtons || showCheckout) && (
        <SectionCard
          icon={TaskDone01Icon}
          title={showStatusButtons ? t('statusLabel') : t('statusButtonCheckout')}
          compact
        >
          <div className="grid grid-cols-1 gap-1.5">
            {open &&
              stepStatuses.map((status) => (
                <Button
                  key={status}
                  variant="outline"
                  size="sm"
                  onClick={() => onStatusUpdate(status)}
                  disabled={loading || order.status === status}
                  className="justify-start h-8 text-xs"
                >
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full mr-1.5',
                      status === 'ready' ? 'bg-status-success' : 'bg-status-warning',
                    )}
                  />
                  {t(STATUS_BUTTON_KEY[status])}
                </Button>
              ))}
            {showCheckout && (
              <Button
                size="sm"
                onClick={onShowPayment}
                disabled={loading}
                className="bg-status-success hover:bg-status-success/90 text-accent-text h-8 text-xs"
              >
                <HugeiconsIcon size={14} icon={CreditCardIcon} strokeWidth={1.5} />
                {t('statusButtonCheckout')}
              </Button>
            )}
            {/* Sans droit d'argent (serveur, chef): la commande se marque servie,
                le caissier l'encaisse ensuite. Avec ce droit, le meme geste reste
                offert des que rien n'est a encaisser par le bouton rapide
                (payee, payee en partie, remboursee). */}
            {open && canServe && (!canPay || paymentStatus !== 'pending') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onStatusUpdate('delivered')}
                disabled={loading}
                className="justify-start h-8 text-xs"
              >
                <HugeiconsIcon size={14} icon={CheckmarkCircle02Icon} strokeWidth={1.5} />
                {t('statusButtonServed')}
              </Button>
            )}
          </div>

          {/* Pour tout le personnel (avant cette PR, un second encadre l'affichait
              aussi a qui ne peut pas encaisser): rien ne se perd. */}
          {showStatusButtons && order.status !== 'ready' && (
            <p className="mt-2 text-[10px] text-status-warning flex items-start gap-1">
              <HugeiconsIcon
                size={12}
                icon={AlertCircleIcon}
                strokeWidth={1.5}
                className="shrink-0 mt-0.5"
              />
              {t('warningReadyBeforeCheckout')}
            </p>
          )}
        </SectionCard>
      )}

      {/* Print */}
      <SectionCard icon={PrinterIcon} title={t('printLabel')} compact>
        <div className="grid grid-cols-1 gap-1.5">
          <Button variant="secondary" size="sm" onClick={onPrintKitchen} className="h-8 text-xs">
            <HugeiconsIcon size={14} icon={PrinterIcon} strokeWidth={1.5} />
            {seg.printProductionTicket}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onPrintReceipt}
            disabled={!canPrintReceipt}
            className="h-8 text-xs"
          >
            <HugeiconsIcon size={14} icon={ReceiptTextIcon} strokeWidth={1.5} />
            {t('printClientReceipt')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onPrintInvoice}
            disabled={!canPrintInvoice}
            className="h-8 text-xs"
          >
            <HugeiconsIcon size={14} icon={File02Icon} strokeWidth={1.5} />
            {t('printInvoice')}
          </Button>
        </div>
      </SectionCard>

      {/* Payment ledger: split/partial tenders + refund (audit H2/H8) */}
      <OrderPaymentPanel
        tenantId={order.tenant_id}
        orderId={order.id}
        currency={currency}
        canComp={canComp}
        onUpdate={onUpdate}
        orderCancelled={order.status === 'cancelled'}
      />

      {/* Annuler depuis la fiche: seul chemin pour une commande ancienne (une
          commande d'ardoise remboursée, par exemple). Masque si l'annulation
          n'est pas permise. */}
      <CancelOrderButton order={order} onCancelled={onUpdate} />
    </div>
  );
}

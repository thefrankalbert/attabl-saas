'use client';

import type { Order, Tenant, CurrencyCode } from '@/types/admin.types';
import PaymentModal from './PaymentModal';
import { useOrderDetails } from './order-details/useOrderDetails';
import { OrderInfoHeader } from './order-details/OrderInfoHeader';
import { OrderItemsList } from './order-details/OrderItemsList';
import { OrderActionsPanel } from './order-details/OrderActionsPanel';

interface OrderDetailsProps {
  order: Order;
  onClose: () => void;
  onUpdate: () => void;
  tenant?: Partial<Tenant>;
  currency?: CurrencyCode;
}

export default function OrderDetails({
  order,
  onClose,
  onUpdate,
  tenant,
  currency = 'XAF',
}: OrderDetailsProps) {
  const {
    loading,
    showPayment,
    setShowPayment,
    canPay,
    canComp,
    canSetStatus,
    isComp,
    fmt,
    fmtMajor,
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
  } = useOrderDetails({ order, onClose, onUpdate, tenant, currency });

  return (
    <>
      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
        {/* -- Left: order info + items ---------------------- */}
        <div className="lg:flex-1 flex flex-col min-w-0">
          {/* Static: status bar + info - compact */}
          <OrderInfoHeader
            order={order}
            isComp={isComp}
            statusStyle={statusStyle}
            displayTotal={displayTotal}
            tipAmount={tipAmount}
            fmt={fmt}
            locale={locale}
            serviceLabels={serviceLabels}
          />

          {/* Items list (scrolls with the page, audit B129) */}
          <OrderItemsList
            order={order}
            itemCount={itemCount}
            hasBreakdown={hasBreakdown}
            displayTotal={displayTotal}
            tipAmount={tipAmount}
            currency={currency}
            fmt={fmt}
            fmtMajor={fmtMajor}
          />
        </div>

        {/* -- Right: actions panel ------------------------- */}
        <OrderActionsPanel
          order={order}
          loading={loading}
          isComp={isComp}
          canPay={canPay}
          canComp={canComp}
          canSetStatus={canSetStatus}
          currency={currency}
          onUpdate={onUpdate}
          onStatusUpdate={(status) => void handleStatusUpdate(status)}
          onShowPayment={() => setShowPayment(true)}
          onPrintKitchen={handlePrintKitchen}
          onPrintReceipt={handlePrintReceipt}
          onPrintInvoice={handlePrintInvoice}
        />
      </div>

      {showPayment && (
        <PaymentModal
          onClose={() => setShowPayment(false)}
          order={order}
          canComp={canComp}
          onSuccess={() => {
            setShowPayment(false);
            onUpdate();
            // Encaisser ne sert que ce qui est pret : une commande payee d'avance
            // reste en cuisine. La fiche se ferme une fois, meme si ce statut echoue :
            // laissee ouverte, elle afficherait encore un reste a payer.
            if (order.status === 'ready') void handleStatusUpdate('delivered', false);
            onClose();
          }}
        />
      )}
    </>
  );
}

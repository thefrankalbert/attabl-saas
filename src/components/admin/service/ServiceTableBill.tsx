'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDataTransferHorizontalIcon, ServingFoodIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/use-toast';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { usePermissions } from '@/hooks/usePermissions';
import type { TableBillState } from '@/hooks/useTableBill';
import { formatAmountMinor } from '@/lib/utils/money';
import { lineDetails } from '@/lib/utils/order-line-display';
import type { TableBillOrder } from '@/services/order/table-bill';
import { formatTimeHHMM } from './service-status';
import { ReassignTableDialog, type ReassignFreeTable } from './ReassignTableDialog';

interface Props {
  state: TableBillState & { retry: () => void };
  /** Devise du tenant. Tous les montants sont en unites MINEURES. */
  currency: string;
  freeTables: ReassignFreeTable[];
  onReassigned: () => void;
}

/** Commandes de la visite en cours et reste a payer. N'additionne rien. */
export function ServiceTableBill({ state, currency, freeTables, onReassigned }: Props) {
  const t = useTranslations('service');
  const tc = useTranslations('common');
  const { toast } = useToast();
  const { can } = usePermissions();
  const [movingId, setMovingId] = useState<string | null>(null);

  // La base cache a un serveur les commandes suivies par un collegue: le reste
  // a payer affiche peut donc etre partiel, et l'ecran le dit.
  const seesWholeTable = can({ anyOf: ['reports.money', 'orders.pay'] });
  const followedOnly = seesWholeTable ? null : (
    <p className="mt-1.5 text-xs text-app-text-muted">{t('billFollowedOnly')}</p>
  );

  if (state.status === 'loading') {
    return <Skeleton className="h-24 w-full" role="status" aria-label={tc('loading')} />;
  }
  if (!state.bill) {
    return (
      <div role="alert" className="rounded border border-app-border bg-app-elevated p-3 text-xs">
        <p className="text-app-text">{t('billLoadError')}</p>
        <Button variant="outline" className="mt-2 min-h-[44px] w-full" onClick={state.retry}>
          {tc('retry')}
        </Button>
      </div>
    );
  }

  const { orders, remaining } = state.bill;
  if (orders.length === 0) {
    return (
      <>
        <AdminEmptyState icon={ServingFoodIcon} title={t('orderEmpty')} compact />
        {followedOnly}
      </>
    );
  }

  return (
    <>
      <div className="flex items-baseline justify-between gap-3 rounded border border-app-border bg-app-elevated px-3 py-2.5 text-app-text">
        <span className="text-sm font-medium">{t('billRemaining')}</span>
        {remaining === null ? (
          <span className="text-right text-xs">{t('billUnknown')}</span>
        ) : (
          <span className="font-mono text-base font-semibold">
            {formatAmountMinor(remaining, currency)}
          </span>
        )}
      </div>
      {followedOnly}

      <ul className="mt-3 space-y-3">
        {orders.map((order) => (
          <li key={order.id} className="rounded border border-app-border bg-app-elevated text-xs">
            <OrderBlock order={order} currency={currency} />
            {order.canMove && (
              <div className="border-t border-app-border/60 p-2">
                <Button
                  variant="outline"
                  className="min-h-[44px] w-full gap-2"
                  onClick={() => setMovingId(order.id)}
                >
                  <HugeiconsIcon
                    icon={ArrowDataTransferHorizontalIcon}
                    size={14}
                    strokeWidth={1.5}
                  />
                  {t('moveTableBtn')}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {movingId && (
        <ReassignTableDialog
          open
          onOpenChange={(open) => {
            if (!open) setMovingId(null);
          }}
          orderId={movingId}
          freeTables={freeTables}
          onReassigned={onReassigned}
          toast={toast}
          labels={{
            title: t('reassignTitle'),
            description: t('reassignDescription'),
            placeholder: t('reassignPlaceholder'),
            noFreeTables: t('reassignNoFreeTables'),
            confirm: t('reassignConfirm'),
            cancel: tc('cancel'),
            moving: t('reassignMoving'),
            success: t('reassignSuccess'),
            error: t('reassignError'),
          }}
        />
      )}
    </>
  );
}

function OrderBlock({ order, currency }: { order: TableBillOrder; currency: string }) {
  const t = useTranslations('service');
  const tc = useTranslations('common');
  const money = (amount: number) => formatAmountMinor(amount, currency);
  const amounts: [string, string][] = [[tc('total'), money(order.total)]];
  if (order.tip > 0) amounts.push([t('billTip'), money(order.tip)]);
  if (order.paymentStatus === 'partial' && order.paid !== null && order.remaining !== null) {
    amounts.push([t('billAlreadyPaid'), money(order.paid)]);
    amounts.push([t('billRemaining'), money(order.remaining)]);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
        <span className="mr-auto text-app-text-muted">
          {order.orderNumber && <span className="font-mono">{order.orderNumber}</span>}{' '}
          {t('orderOpened')} {formatTimeHHMM(order.createdAt)}
        </span>
        <Badge variant="outline" className="font-normal">
          {t(`billPayment.${order.paymentStatus}`)}
        </Badge>
        {order.served && (
          <Badge variant="outline" className="font-normal">
            {t('billServed')}
          </Badge>
        )}
      </div>
      <ul className="px-3 py-2">
        {order.items.map((item) => (
          <li key={item.id} className="py-1 text-app-text">
            <span className="font-mono text-app-text-muted">x{item.quantity}</span> {item.name}
            {lineDetails(
              item.notes,
              item.modifiers.map((m) => ({ ...m, price: 0 })),
            ).map((detail) => (
              <div key={detail} className="pl-6 text-app-text-muted">
                {detail}
              </div>
            ))}
          </li>
        ))}
      </ul>
      <dl className="space-y-1 border-t border-app-border/60 px-3 py-2">
        {amounts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-app-text-muted">{label}</dt>
            <dd className="font-mono text-app-text">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

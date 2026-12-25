'use client';

import { useTimeZone } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, Restaurant01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { formatTimeHHMM, getElapsedMinutes } from './service-status';
import { orderDisplayLabel } from '@/components/admin/orders/order-display-label';
import type { Order } from '@/types/admin.types';

interface Props {
  readyOrders: Order[];
  now: number;
  labels: {
    title: string;
    empty: string;
    markDelivered: string;
    tableShort: string;
    minutesAgoShort: (min: number) => string;
    itemsCount: (n: number) => string;
  };
  onMarkDelivered: (orderId: string) => void;
}

export function ServiceMobileOrders({ readyOrders, now, labels, onMarkDelivered }: Props) {
  const timeZone = useTimeZone();
  return (
    <section className="shrink-0 border-b border-app-border/50 bg-app-card px-4 py-3 lg:hidden">
      <header className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[1.2px] text-app-text-muted">
        <HugeiconsIcon
          size={12}
          icon={Restaurant01Icon}
          strokeWidth={1.5}
          className="text-status-warning"
        />
        <span>{labels.title}</span>
        <span className="ml-auto font-mono font-medium text-app-text-secondary">
          {readyOrders.length}
        </span>
      </header>

      {readyOrders.length === 0 ? (
        <AdminEmptyState compact icon={Restaurant01Icon} title={labels.empty} />
      ) : (
        <div className="flex flex-col gap-1.5">
          {readyOrders.map((order) => {
            const items = order.items ?? [];
            const minutes = getElapsedMinutes(order.created_at, now);
            return (
              <div
                key={order.id}
                className="flex items-center gap-2.5 rounded border border-app-border bg-app-elevated p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-app-text">
                      {/* No table (dine-in sent without one): a bare "T." told the waiter
                          nothing, the order number at least identifies the ticket. */}
                      {order.table_number
                        ? `${labels.tableShort} ${order.table_number}`
                        : orderDisplayLabel(order)}
                    </span>
                    <span className="text-[10px] tabular-nums text-app-text-muted">
                      {formatTimeHHMM(order.created_at, timeZone)} -{' '}
                      {labels.minutesAgoShort(minutes)}
                    </span>
                  </div>
                  <div className="text-[11px] text-app-text-secondary">
                    {labels.itemsCount(items.length)}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onMarkDelivered(order.id)}
                  className="h-8 shrink-0 gap-1 bg-status-success-solid px-2.5 text-[11px] font-semibold text-white hover:bg-status-success-solid/90"
                >
                  <HugeiconsIcon size={12} icon={CheckmarkCircle02Icon} strokeWidth={1.5} />
                  {labels.markDelivered}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

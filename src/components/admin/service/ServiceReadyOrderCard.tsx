'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, Restaurant01Icon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { orderDisplayLabel } from '@/components/admin/orders/order-display-label';
import { formatTimeHHMM, getElapsedMinutes } from './service-status';
import type { Order } from '@/types/admin.types';

export interface ServiceReadyOrderLabels {
  markDelivered: string;
  tableShort: string;
  itemsCount: (count: number) => string;
  minutesAgoShort: (min: number) => string;
}

interface Props {
  order: Order;
  now: number;
  labels: ServiceReadyOrderLabels;
  onMarkDelivered: (orderId: string) => void;
}

/** Une commande prete a servir, avec le bouton "Livre". */
export function ServiceReadyOrderCard({ order, now, labels, onMarkDelivered }: Props) {
  const items = order.items ?? [];
  return (
    <Card className="space-y-2 p-3 shadow-none">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-app-text">
          <HugeiconsIcon
            icon={Restaurant01Icon}
            size={16}
            strokeWidth={1.5}
            className="shrink-0 text-status-warning"
          />
          {/* No table (dine-in sent without one): a bare "T." told the waiter
              nothing, the order number at least identifies the ticket. */}
          <span className="truncate">
            {order.table_number
              ? `${labels.tableShort} ${order.table_number}`
              : orderDisplayLabel(order)}
          </span>
        </p>
        <span className="shrink-0 text-xs tabular-nums text-app-text-muted">
          {formatTimeHHMM(order.created_at)}
        </span>
      </div>
      <ul className="text-sm text-app-text-secondary">
        {items.slice(0, 3).map((it, k) => (
          <li key={k}>
            <span className="text-app-text-muted">x{it.quantity}</span> {it.name}
          </li>
        ))}
        {items.length > 3 && <li className="text-xs text-app-text-muted">+{items.length - 3}</li>}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <Badge variant="warning">{labels.itemsCount(items.length)}</Badge>
          <span className="text-xs tabular-nums text-app-text-muted">
            {labels.minutesAgoShort(getElapsedMinutes(order.created_at, now))}
          </span>
        </span>
        <Button
          type="button"
          size="sm"
          onClick={() => onMarkDelivered(order.id)}
          className="h-11 bg-status-success-solid px-4 text-white hover:bg-status-success-solid/90"
        >
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} strokeWidth={1.5} />
          {labels.markDelivered}
        </Button>
      </div>
    </Card>
  );
}

'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Restaurant01Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ServiceReadyOrderCard, type ServiceReadyOrderLabels } from './ServiceReadyOrderCard';
import type { Order } from '@/types/admin.types';

interface Props {
  readyOrders: Order[];
  now: number;
  labels: ServiceReadyOrderLabels & {
    title: string;
    empty: string;
  };
  onMarkDelivered: (orderId: string) => void;
}

/** Telephone et tablette: ce que le serveur doit faire d'abord, avant les tables. */
export function ServiceMobileOrders({ readyOrders, now, labels, onMarkDelivered }: Props) {
  return (
    <Card className="lg:hidden">
      <CardHeader className="flex-row items-center gap-2 space-y-0 pb-3">
        <HugeiconsIcon
          icon={Restaurant01Icon}
          size={16}
          strokeWidth={1.5}
          className="text-status-warning"
        />
        <CardTitle className="text-base">{labels.title}</CardTitle>
        <Badge variant="secondary" className="ml-auto">
          {readyOrders.length}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-2">
        {readyOrders.length === 0 ? (
          <AdminEmptyState compact icon={Restaurant01Icon} title={labels.empty} />
        ) : (
          readyOrders.map((order) => (
            <ServiceReadyOrderCard
              key={order.id}
              order={order}
              now={now}
              labels={labels}
              onMarkDelivered={onMarkDelivered}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}

'use client';

import { Restaurant01Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ServiceReadyOrderCard, type ServiceReadyOrderLabels } from './ServiceReadyOrderCard';
import { ServiceServersList, type ServiceServersListLabels } from './ServiceServersList';
import type { ServiceServerVM } from './service.types';
import type { Order } from '@/types/admin.types';

export interface ServiceSidePanelLabels extends ServiceServersListLabels, ServiceReadyOrderLabels {
  tabServers: string;
  tabOrders: string;
  ordersEmpty: string;
}

interface Props {
  servers: ServiceServerVM[];
  readyOrders: Order[];
  now: number;
  highlightServerId: string | null;
  /** Faux: panneau reduit aux serveurs (telephone et tablette). */
  withOrders?: boolean;
  labels: ServiceSidePanelLabels;
  onHighlightServer: (serverId: string | null) => void;
  onMarkDelivered: (orderId: string) => void;
}

/** Panneau lateral: onglet Serveurs (en service, disponibles) et onglet Commandes (pretes a servir). */
export function ServiceSidePanel({
  servers,
  readyOrders,
  now,
  highlightServerId,
  withOrders = true,
  labels,
  onHighlightServer,
  onMarkDelivered,
}: Props) {
  // Sous lg les commandes pretes sont deja en tete de page (ServiceMobileOrders).
  if (!withOrders) {
    return (
      <Card className="min-w-0">
        <CardContent className="space-y-3 p-3">
          <h2 className="text-base font-semibold text-app-text">{labels.tabServers}</h2>
          <ServiceServersList
            servers={servers}
            highlightServerId={highlightServerId}
            labels={labels}
            onHighlightServer={onHighlightServer}
          />
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="min-w-0">
      <CardContent className="p-3">
        <Tabs defaultValue="servers">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="servers" className="gap-1.5">
              {labels.tabServers}
              <Badge variant="secondary" className="px-1.5 py-0">
                {servers.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="orders" className="gap-1.5">
              {labels.tabOrders}
              <Badge variant="secondary" className="px-1.5 py-0">
                {readyOrders.length}
              </Badge>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="servers" className="mt-3">
            <ServiceServersList
              servers={servers}
              highlightServerId={highlightServerId}
              labels={labels}
              onHighlightServer={onHighlightServer}
            />
          </TabsContent>
          <TabsContent value="orders" className="mt-3 space-y-2">
            {readyOrders.length === 0 ? (
              <AdminEmptyState compact icon={Restaurant01Icon} title={labels.ordersEmpty} />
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
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

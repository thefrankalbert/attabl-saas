'use client';

import { useCallback, useEffect, useState } from 'react';
import { releaseStaleTablesThrottled } from '@/lib/pos/release-stale-tables';
import { createClient } from '@/lib/supabase/client';
import { createOrderService } from '@/services/order.service';
import {
  createServiceManagerService,
  type OpenTableSession,
} from '@/services/service-manager.service';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { logger } from '@/lib/logger';
import type { ZoneWithTables } from './service.types';
import type { FloorServer, Order } from '@/types/admin.types';

/**
 * Donnees de la page Service: chargement initial, temps reel sur les commandes
 * (une commande qui bouge deplace la liste "a servir" ET l'occupation des tables)
 * et commande en cours de la table selectionnee.
 */
export function useServiceData(tenantId: string, selectedId: string | null) {
  const [zones, setZones] = useState<ZoneWithTables[]>([]);
  const [servers, setServers] = useState<FloorServer[]>([]);
  const [readyOrders, setReadyOrders] = useState<Order[]>([]);
  const [openSessions, setOpenSessions] = useState<OpenTableSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null);

  const loadReadyOrders = useCallback(async () => {
    try {
      const orderService = createOrderService(createClient());
      const data = await orderService.listReadyOrdersToday(tenantId);
      setReadyOrders(data as Order[]);
    } catch (error) {
      logger.error('Failed to load ready orders', error);
    }
  }, [tenantId]);

  const loadOpenSessions = useCallback(async () => {
    try {
      // Paid tables never marked served free themselves after a delay.
      await releaseStaleTablesThrottled();
      const svc = createServiceManagerService(createClient());
      setOpenSessions(await svc.listOpenSessions(tenantId));
    } catch (error) {
      logger.error('Failed to load open table sessions', error);
    }
  }, [tenantId]);

  useEffect(() => {
    let cancelled = false;
    async function fetchData() {
      try {
        const svc = createServiceManagerService(createClient());
        const data = await svc.loadDashboard(tenantId);
        if (cancelled) return;
        setZones(data.zones as ZoneWithTables[]);
        setServers(data.servers);
        setReadyOrders(data.readyOrders as Order[]);
        setOpenSessions(data.openSessions);
      } catch (error) {
        if (!cancelled) logger.error('Failed to load service dashboard', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void fetchData();
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const refresh = () => {
    void loadReadyOrders();
    void loadOpenSessions();
  };
  useRealtimeSubscription<Record<string, unknown>>({
    channelName: `service_orders_${tenantId}`,
    table: 'orders',
    filter: `tenant_id=eq.${tenantId}`,
    // An order change moves both the ready-to-serve list AND table occupancy:
    // a new dine-in order opens a table session, settling it closes the session.
    onInsert: refresh,
    onUpdate: refresh,
    onDelete: refresh,
  });

  // Load current open order for the selected table.
  // The "set to null when selectedId becomes null" branch intentionally uses
  // setState in an effect (ESLint's `react-hooks/set-state-in-effect` is
  // overly strict for this reset-on-key pattern; deriving the order purely
  // via useMemo would require a non-blocking fetch primitive not available).
  useEffect(() => {
    let cancelled = false;
    if (!selectedId) {
      setCurrentOrder(null);
      return;
    }
    void (async () => {
      try {
        const orderService = createOrderService(createClient());
        const data = await orderService.getCurrentOrderForTable(tenantId, selectedId);
        if (cancelled) return;
        if (!data) {
          setCurrentOrder(null);
          return;
        }
        const raw = data as Record<string, unknown>;
        const orderItems = (raw.order_items ?? []) as Array<Record<string, unknown>>;
        const transformed: Order = {
          ...(raw as unknown as Order),
          items: orderItems.map((oi) => ({
            id: (oi.id as string) ?? '',
            name: (oi.item_name as string) || 'Item',
            quantity: (oi.quantity as number) || 0,
            price: (oi.price_at_order as number) || 0,
          })),
        };
        setCurrentOrder(transformed);
      } catch (error) {
        if (cancelled) return;
        logger.error('Failed to load current order for table', error);
        setCurrentOrder(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, tenantId]);

  return {
    zones,
    servers,
    readyOrders,
    setReadyOrders,
    openSessions,
    loading,
    currentOrder,
    loadReadyOrders,
    loadOpenSessions,
  };
}

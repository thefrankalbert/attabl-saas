'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { actionUpdateOrderStatus } from '@/app/actions/orders';
import { useAssignments } from '@/hooks/queries/useAssignments';
import { useAssignServer, useReleaseAssignment } from '@/hooks/mutations/useAssignment';
import { useContextualShortcuts } from '@/hooks/useContextualShortcuts';
import type { ShortcutDefinition } from '@/hooks/useKeyboardShortcuts';
import { useToast } from '@/components/ui/use-toast';
import { logger } from '@/lib/logger';
import { ServiceMetricsBar } from './service/ServiceMetricsBar';
import { ServiceFloorPlan } from './service/ServiceFloorPlan';
import { ServiceSidePanel } from './service/ServiceSidePanel';
import { ServiceTableDetail } from './service/ServiceTableDetail';
import { ServiceMobileOrders } from './service/ServiceMobileOrders';
import type { ServiceViewMode } from './service/ServiceToolbar';
import { useServiceData } from './service/use-service-data';
import { useServiceLabels } from './service/use-service-labels';
import { ServiceManagerSkeleton } from './service/ServiceManagerSkeleton';
import { buildServerVMs, buildTableVMs, getElapsedMinutes } from './service/service-status';
import type { ServiceServerVM, ServiceTableStatus } from './service/service.types';

interface Props {
  tenantId: string;
  /** Devise de comptabilisation du tenant. Les montants stockes sont en unites mineures. */
  currency: string;
}

export default function ServiceManager({ tenantId, currency }: Props) {
  const t = useTranslations('service');
  const tc = useTranslations('common');
  const ts = useTranslations('shortcuts');

  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [statusFilters, setStatusFilters] = useState<ServiceTableStatus[]>([]);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ServiceViewMode>('grid');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [highlightServerId, setHighlightServerId] = useState<string | null>(null);
  const [planEditMode, setPlanEditMode] = useState(false);

  const {
    zones,
    servers,
    readyOrders,
    setReadyOrders,
    openSessions,
    loading,
    currentOrder,
    loadReadyOrders,
    loadOpenSessions,
  } = useServiceData(tenantId, selectedId);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const { toast } = useToast();
  const { data: assignments = [] } = useAssignments(tenantId);
  const assignServer = useAssignServer(tenantId);
  const releaseAssignment = useReleaseAssignment(tenantId);

  const tableVMs = useMemo(
    () => buildTableVMs(zones, assignments, openSessions),
    [zones, assignments, openSessions],
  );

  const allTables = useMemo(
    () => zones.flatMap((z) => z.tables.filter((tbl) => tbl.is_active)),
    [zones],
  );

  // Free tables (no open session) are the valid destinations for a reassign.
  const freeTables = useMemo(
    () =>
      tableVMs
        .filter((vm) => vm.status === 'free')
        .map((vm) => ({
          tableNumber: vm.table.table_number,
          label: vm.table.display_name || vm.table.table_number,
        })),
    [tableVMs],
  );

  const serverVMs = useMemo(
    () => buildServerVMs(servers, assignments, allTables),
    [servers, assignments, allTables],
  );

  const serverById = useMemo(() => {
    const m = new Map<string, ServiceServerVM>();
    for (const vm of serverVMs) m.set(vm.server.id, vm);
    return m;
  }, [serverVMs]);

  const avgDurationMin = useMemo(() => {
    if (assignments.length === 0) return 0;
    return Math.round(
      assignments.reduce((s, a) => s + getElapsedMinutes(a.started_at, now), 0) /
        assignments.length,
    );
  }, [assignments, now]);

  const selectedVM = useMemo(
    () => tableVMs.find((vm) => vm.table.id === selectedId) ?? null,
    [tableVMs, selectedId],
  );

  const handleMarkDelivered = useCallback(
    async (orderId: string) => {
      setReadyOrders((prev) => prev.filter((o) => o.id !== orderId));
      try {
        const result = await actionUpdateOrderStatus(tenantId, orderId, 'delivered');
        if (result.error) throw new Error(result.error);
        toast({ title: t('markDelivered') });
      } catch (error) {
        logger.error('Failed to mark order as delivered', error);
        toast({ title: tc('error'), variant: 'destructive' });
        void loadReadyOrders();
      }
    },
    [tenantId, loadReadyOrders, setReadyOrders, toast, tc, t],
  );

  // Drop on a table card or plan table, and the Select in the detail sheet: same assignment.
  const handleAssign = useCallback(
    (tableId: string, serverId: string) => {
      assignServer.mutate({ tableId, serverId });
    },
    [assignServer],
  );

  const handleRelease = useCallback(
    (assignmentId: string) => {
      // Resolu ici plutot qu'en prop a travers le plan de salle: sert de cle
      // d'ordre de rejeu hors ligne (OFF-08), release et assign d'une meme table.
      const tableId = assignments.find((a) => a.id === assignmentId)?.table_id;
      releaseAssignment.mutate({ assignmentId, tableId });
    },
    [releaseAssignment, assignments],
  );

  // -- Keyboard shortcuts ------------------------------------
  const shortcuts = useMemo<ShortcutDefinition[]>(
    () => [
      {
        id: 'service-focus-search',
        label: ts('toggleFilters'),
        section: 'contextual',
        keys: ['f'],
        action: () => {
          const input = document.querySelector<HTMLInputElement>('[data-service-search-input]');
          input?.focus();
        },
      },
      {
        id: 'service-view-grid',
        label: t('gridMode'),
        section: 'contextual',
        keys: ['g'],
        action: () => setViewMode('grid'),
      },
      {
        id: 'service-clear-highlight',
        label: t('clearFilter'),
        section: 'contextual',
        keys: ['c'],
        action: () => setHighlightServerId(null),
      },
      {
        id: 'service-close-detail',
        label: tc('close'),
        section: 'contextual',
        keys: ['Escape'],
        action: () => {
          setSelectedId(null);
          setHighlightServerId(null);
        },
      },
    ],
    [ts, t, tc],
  );
  useContextualShortcuts(shortcuts);

  const { floorLabels, metricsLabels, panelLabels, mobileOrdersLabels, detailLabels } =
    useServiceLabels();

  if (loading) {
    return <ServiceManagerSkeleton />;
  }

  return (
    // Le shell admin n'a qu'un conteneur defilant (main#main-content): la page
    // s'ecoule normalement, sans hauteur fixe ni defilement interne.
    <div className="flex min-w-0 flex-col gap-4">
      <ServiceMetricsBar
        tables={tableVMs}
        avgDurationMin={avgDurationMin}
        assignmentsCount={assignments.length}
        labels={metricsLabels}
      />

      {/* Phone/tablet: what the waiter must act on comes first. */}
      <ServiceMobileOrders
        readyOrders={readyOrders}
        now={now}
        labels={mobileOrdersLabels}
        onMarkDelivered={handleMarkDelivered}
      />

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ServiceFloorPlan
          tenantId={tenantId}
          zones={zones}
          tables={tableVMs}
          now={now}
          serverById={serverById}
          activeZoneId={activeZoneId}
          statusFilters={statusFilters}
          search={search}
          viewMode={viewMode}
          selectedId={selectedId}
          dragOverId={dragOverId}
          highlightServerId={highlightServerId}
          planEditMode={planEditMode}
          labels={floorLabels}
          onZoneChange={setActiveZoneId}
          onStatusFilters={setStatusFilters}
          onSearch={setSearch}
          onViewMode={setViewMode}
          onSelect={setSelectedId}
          onRelease={handleRelease}
          onDragOver={setDragOverId}
          onDragLeave={(id) => setDragOverId((cur) => (cur === id ? null : cur))}
          onDrop={handleAssign}
          onClearHighlight={() => setHighlightServerId(null)}
          onTogglePlanEdit={() => setPlanEditMode((v) => !v)}
        />

        <div className="min-w-0">
          <div className="hidden lg:block">
            <ServiceSidePanel
              servers={serverVMs}
              readyOrders={readyOrders}
              now={now}
              highlightServerId={highlightServerId}
              labels={panelLabels}
              onHighlightServer={setHighlightServerId}
              onMarkDelivered={handleMarkDelivered}
            />
          </div>
          <div className="lg:hidden">
            <ServiceSidePanel
              withOrders={false}
              servers={serverVMs}
              readyOrders={readyOrders}
              now={now}
              highlightServerId={highlightServerId}
              labels={panelLabels}
              onHighlightServer={setHighlightServerId}
              onMarkDelivered={handleMarkDelivered}
            />
          </div>
        </div>
      </div>

      <ServiceTableDetail
        vm={selectedVM}
        servers={serverVMs}
        currentOrder={currentOrder}
        currency={currency}
        freeTables={freeTables}
        onClose={() => setSelectedId(null)}
        onAssignServer={handleAssign}
        onRelease={handleRelease}
        onReassigned={() => {
          void loadOpenSessions();
          void loadReadyOrders();
          setSelectedId(null);
        }}
        labels={detailLabels}
      />
    </div>
  );
}

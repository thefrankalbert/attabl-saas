'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ServicePlanRoom, type ServicePlanRoomLabels } from './ServicePlanRoom';
import { ServiceTableGrid, type ServiceTableGridLabels } from './ServiceTableGrid';
import { ServiceToolbar, type ServiceToolbarLabels, type ServiceViewMode } from './ServiceToolbar';
import type { ServiceServerVM, ServiceTableStatus, ServiceTableVM } from './service.types';
import type { Zone } from '@/types/admin.types';

export interface ServiceFloorLabels
  extends ServiceToolbarLabels, ServiceTableGridLabels, ServicePlanRoomLabels {
  noTablesMatch: string;
  filteredByServerLabel: (name: string) => string;
  clearFilterAria: string;
}

interface Props {
  tenantId: string;
  zones: Zone[];
  tables: ServiceTableVM[];
  now: number;
  serverById: Map<string, ServiceServerVM>;
  activeZoneId: string | null;
  statusFilters: ServiceTableStatus[];
  search: string;
  viewMode: ServiceViewMode;
  selectedId: string | null;
  dragOverId: string | null;
  highlightServerId: string | null;
  planEditMode: boolean;
  labels: ServiceFloorLabels;
  onZoneChange: (zoneId: string | null) => void;
  onStatusFilters: (next: ServiceTableStatus[]) => void;
  onSearch: (value: string) => void;
  onViewMode: (mode: ServiceViewMode) => void;
  onSelect: (tableId: string) => void;
  onRelease: (assignmentId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
  onClearHighlight: () => void;
  onTogglePlanEdit: () => void;
}

/** Colonne principale de la page: barre d'outils, puis les tables en Grille ou en Plan. */
export function ServiceFloorPlan({
  tenantId,
  zones,
  tables,
  now,
  serverById,
  activeZoneId,
  statusFilters,
  search,
  viewMode,
  selectedId,
  dragOverId,
  highlightServerId,
  planEditMode,
  labels,
  onZoneChange,
  onStatusFilters,
  onSearch,
  onViewMode,
  onSelect,
  onRelease,
  onDragOver,
  onDragLeave,
  onDrop,
  onClearHighlight,
  onTogglePlanEdit,
}: Props) {
  const query = search.trim().toLowerCase();
  const filtered = tables.filter((t) => {
    if (highlightServerId && t.assignment?.server_id !== highlightServerId) return false;
    if (statusFilters.length > 0 && !statusFilters.includes(t.status)) return false;
    if (query) {
      const label = (t.table.display_name || t.table.table_number || '').toLowerCase();
      if (!label.includes(query)) return false;
    }
    return true;
  });

  const highlightedServer = highlightServerId ? serverById.get(highlightServerId) : undefined;
  const rooms = (activeZoneId ? zones.filter((z) => z.id === activeZoneId) : zones)
    .map((zone) => ({ zone, tables: filtered.filter((t) => t.table.zone_id === zone.id) }))
    .filter((room) => room.tables.length > 0);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <ServiceToolbar
        zones={zones}
        tables={tables}
        activeZoneId={activeZoneId}
        statusFilters={statusFilters}
        search={search}
        viewMode={viewMode}
        planEditMode={planEditMode}
        labels={labels}
        onZoneChange={onZoneChange}
        onStatusFilters={onStatusFilters}
        onSearch={onSearch}
        onViewMode={onViewMode}
        onTogglePlanEdit={onTogglePlanEdit}
      />

      {highlightedServer && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">
            {labels.filteredByServerLabel(highlightedServer.server.full_name ?? '-')}
          </Badge>
          <Button type="button" variant="ghost" size="sm" onClick={onClearHighlight}>
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
            {labels.clearFilterAria}
          </Button>
        </div>
      )}

      {rooms.length === 0 ? (
        <AdminEmptyState compact icon={Search01Icon} title={labels.noTablesMatch} />
      ) : (
        rooms.map(({ zone, tables: roomTables }) =>
          viewMode === 'plan' ? (
            <ServicePlanRoom
              key={zone.id}
              tenantId={tenantId}
              zone={zone}
              tables={roomTables}
              now={now}
              selectedId={selectedId}
              dragOverId={dragOverId}
              editMode={planEditMode}
              labels={labels}
              onSelect={onSelect}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            />
          ) : (
            <ServiceTableGrid
              key={zone.id}
              zoneName={zone.name}
              zoneTag={zone.description || null}
              tables={roomTables}
              now={now}
              selectedId={selectedId}
              dragOverId={dragOverId}
              serverById={serverById}
              labels={labels}
              onSelect={onSelect}
              onRelease={onRelease}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            />
          ),
        )
      )}
    </section>
  );
}

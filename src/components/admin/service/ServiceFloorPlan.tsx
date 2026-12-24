'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  GridViewIcon,
  MapsIcon,
  Move01Icon,
  RotateLeft01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { ServiceRoomSection } from './ServiceRoomSection';
import { ServicePlan2D } from './ServicePlan2D';
import { RoomTab } from './ServiceRoomTab';
import { FilterChip } from './ServiceFilterChip';
import type { PlanPosition, PlanPositions } from './use-plan-positions';
import type { ServiceServerVM, ServiceTableStatus, ServiceTableVM } from './service.types';
import type { Zone } from '@/types/admin.types';

const STATUS_DOT: Record<ServiceTableStatus, string> = {
  free: 'bg-status-success',
  occupied: 'bg-status-info',
  // reserved / cleaning: retained in the type but not surfaced until backend support.
  reserved: 'bg-status-warning',
  cleaning: 'bg-status-error',
};

const ZONE_DOT_COLORS = [
  'bg-status-success',
  'bg-status-info',
  'bg-status-warning',
  'bg-accent',
  'bg-status-error',
];

interface Props {
  zones: Zone[];
  tables: ServiceTableVM[];
  serverById: Map<string, ServiceServerVM>;
  activeZoneId: string | null;
  statusFilters: Set<ServiceTableStatus>;
  search: string;
  viewMode: 'grid' | 'plan';
  selectedId: string | null;
  dragOverId: string | null;
  highlightServerId: string | null;
  onClearHighlight: () => void;
  planEditMode: boolean;
  /** Disposition en cours de lecture. */
  planLoading: boolean;
  /** Droit de placer les tables, et disposition lue. */
  canEditPlan: boolean;
  planPositions: PlanPositions;
  onTogglePlanEdit: () => void;
  onPlanPositionChange: (tableId: string, position: PlanPosition) => void;
  onPlanResetPositions: () => void;
  labels: {
    allTab: string;
    gridMode: string;
    planMode: string;
    searchPlaceholder: string;
    free: string;
    occupied: string;
    reserved: string;
    cleaning: string;
    noTablesMatch: string;
    seatsShort: string;
    emptyServerDropHint: string;
    emptyServerCleaningHint: string;
    emptyServerReserved: string;
    sinceSince: string;
    occupiedSummary: string;
    freeSummary: string;
    reservedSummary: string;
    releaseAria: string;
    filteredByServerLabel: (name: string) => string;
    clearFilterAria: string;
    planSelectZone: string;
    roomPlanLabel: string;
    editLayout: string;
    exitEditLayout: string;
    resetLayout: string;
    editModeHint: string;
  };
  onZoneChange: (zoneId: string | null) => void;
  onToggleStatusFilter: (status: ServiceTableStatus) => void;
  onSearch: (value: string) => void;
  onViewMode: (mode: 'grid' | 'plan') => void;
  onSelect: (tableId: string) => void;
  onRelease: (assignmentId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
}

export function ServiceFloorPlan({
  zones,
  tables,
  serverById,
  activeZoneId,
  statusFilters,
  search,
  viewMode,
  selectedId,
  dragOverId,
  highlightServerId,
  onClearHighlight,
  planEditMode,
  planLoading,
  canEditPlan,
  planPositions,
  onTogglePlanEdit,
  onPlanPositionChange,
  onPlanResetPositions,
  labels,
  onZoneChange,
  onToggleStatusFilter,
  onSearch,
  onViewMode,
  onSelect,
  onRelease,
  onDragOver,
  onDragLeave,
  onDrop,
}: Props) {
  const countsByZone: Record<string, { occ: number; total: number }> = {};
  for (const z of zones) {
    const zoneTables = tables.filter((t) => t.table.zone_id === z.id);
    countsByZone[z.id] = {
      total: zoneTables.length,
      occ: zoneTables.filter((t) => t.status === 'occupied').length,
    };
  }
  const globalOcc = tables.filter((t) => t.status === 'occupied').length;

  const filtered = tables.filter((t) => {
    if (highlightServerId && t.assignment?.server_id !== highlightServerId) return false;
    if (statusFilters.size > 0 && !statusFilters.has(t.status)) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const label = (t.table.display_name || t.table.table_number || '').toLowerCase();
      if (!label.includes(q)) return false;
    }
    return true;
  });

  const highlightedServer = highlightServerId ? serverById.get(highlightServerId) : undefined;

  const zonesToShow = activeZoneId ? zones.filter((z) => z.id === activeZoneId) : zones;

  return (
    <section className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-hidden">
      {/* Room tabs */}
      <div className="flex items-center gap-0.5 overflow-x-auto border-b border-app-border/50 bg-app-bg px-[18px] pt-2.5 [scrollbar-width:none]">
        <RoomTab
          active={!activeZoneId}
          onClick={() => onZoneChange(null)}
          label={labels.allTab}
          count={`${globalOcc}/${tables.length}`}
        />
        {zones.map((zone, idx) => (
          <RoomTab
            key={zone.id}
            active={activeZoneId === zone.id}
            onClick={() => onZoneChange(activeZoneId === zone.id ? null : zone.id)}
            label={zone.name}
            dotClass={ZONE_DOT_COLORS[idx % ZONE_DOT_COLORS.length]}
            count={
              countsByZone[zone.id]
                ? `${countsByZone[zone.id].occ}/${countsByZone[zone.id].total}`
                : undefined
            }
          />
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-app-border/50 bg-app-card px-[18px] py-2.5">
        <div className="relative flex shrink-0 items-center">
          <HugeiconsIcon
            size={14}
            icon={Search01Icon}
            strokeWidth={1.5}
            className="absolute left-2.5 text-app-text-muted"
          />
          <Input
            data-service-search-input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={labels.searchPlaceholder}
            className="h-8 w-[220px] border-app-border bg-app-bg pl-8 text-base md:pr-8 md:text-xs"
          />
          {/* Le raccourci F existe deja (focus sur la recherche, ServiceManager). */}
          <Kbd className="absolute right-2 hidden md:inline-flex">F</Kbd>
        </div>

        <div className="flex flex-1 basis-0 flex-wrap items-center gap-1.5 min-w-[200px]">
          <FilterChip
            active={statusFilters.has('free')}
            onClick={() => onToggleStatusFilter('free')}
            dotClass={STATUS_DOT.free}
            label={labels.free}
          />
          <FilterChip
            active={statusFilters.has('occupied')}
            onClick={() => onToggleStatusFilter('occupied')}
            dotClass={STATUS_DOT.occupied}
            label={labels.occupied}
          />
        </div>

        <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
          <div className="flex overflow-hidden rounded border border-app-border">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onViewMode('grid')}
              className={cn(
                'h-auto flex items-center gap-1.5 rounded-none border-r border-app-border px-2.5 py-1.5 text-[11px]',
                viewMode === 'grid'
                  ? 'bg-app-elevated text-app-text'
                  : 'text-app-text-muted hover:bg-app-hover',
              )}
            >
              <HugeiconsIcon size={12} icon={GridViewIcon} strokeWidth={1.5} />
              {labels.gridMode}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onViewMode('plan')}
              className={cn(
                'h-auto flex items-center gap-1.5 rounded-none px-2.5 py-1.5 text-[11px]',
                viewMode === 'plan'
                  ? 'bg-app-elevated text-app-text'
                  : 'text-app-text-muted hover:bg-app-hover',
              )}
            >
              <HugeiconsIcon size={12} icon={MapsIcon} strokeWidth={1.5} />
              {labels.planMode}
            </Button>
          </div>

          {viewMode === 'plan' && activeZoneId && canEditPlan && (
            <>
              <Button
                type="button"
                variant={planEditMode ? 'default' : 'outline'}
                onClick={onTogglePlanEdit}
                className={cn(
                  'h-8 gap-1.5 px-3 text-xs',
                  planEditMode && 'bg-accent text-accent-text hover:bg-accent/90',
                )}
              >
                <HugeiconsIcon size={12} icon={Move01Icon} strokeWidth={1.5} />
                {planEditMode ? labels.exitEditLayout : labels.editLayout}
              </Button>
              {planEditMode && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onPlanResetPositions}
                  title={labels.resetLayout}
                  aria-label={labels.resetLayout}
                  className="h-8 w-8 p-0"
                >
                  <HugeiconsIcon size={12} icon={RotateLeft01Icon} strokeWidth={1.5} />
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Highlight banner */}
      {highlightedServer && (
        <div className="flex items-center justify-between border-b border-accent/40 bg-accent-muted/30 px-[18px] py-1.5 text-[11px] text-app-text">
          <span>{labels.filteredByServerLabel(highlightedServer.server.full_name ?? '-')}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearHighlight}
            aria-label={labels.clearFilterAria}
            className="h-6 gap-1 px-2 text-[11px]"
          >
            <HugeiconsIcon size={12} icon={Cancel01Icon} strokeWidth={1.5} />
            {labels.clearFilterAria}
          </Button>
        </div>
      )}

      {/* Body */}
      <div className="bg-app-card p-[18px] lg:flex-1 lg:overflow-auto lg:[scrollbar-width:none]">
        {viewMode === 'plan' ? (
          !activeZoneId ? (
            <AdminEmptyState
              compact
              icon={MapsIcon}
              title={labels.planSelectZone}
              className="py-10"
            />
          ) : (
            (() => {
              const zone = zones.find((z) => z.id === activeZoneId);
              const zoneTables = filtered.filter((t) => t.table.zone_id === activeZoneId);
              if (!zone || zoneTables.length === 0) {
                return <AdminEmptyState compact icon={Search01Icon} title={labels.noTablesMatch} />;
              }
              if (planLoading) return <Skeleton className="h-[420px] w-full rounded" />;
              return (
                // Le plan garde sa taille : sur un petit ecran il defile de cote.
                <div className="overflow-x-auto">
                  <ServicePlan2D
                    zoneName={zone.name}
                    tables={zoneTables}
                    roomTableIds={tables
                      .filter((t) => t.table.zone_id === activeZoneId)
                      .map((t) => t.table.id)}
                    selectedId={selectedId}
                    dragOverId={dragOverId}
                    serverById={serverById}
                    editMode={planEditMode}
                    positions={planPositions}
                    onPositionChange={onPlanPositionChange}
                    labels={labels}
                    onSelect={onSelect}
                    onRelease={onRelease}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                  />
                </div>
              );
            })()
          )
        ) : filtered.length === 0 ? (
          <AdminEmptyState compact icon={Search01Icon} title={labels.noTablesMatch} />
        ) : (
          zonesToShow.map((zone, idx) => {
            const zoneTables = filtered.filter((t) => t.table.zone_id === zone.id);
            if (zoneTables.length === 0) return null;
            return (
              <ServiceRoomSection
                key={zone.id}
                zoneName={zone.name}
                zoneTag={zone.description || null}
                swatchClass={ZONE_DOT_COLORS[idx % ZONE_DOT_COLORS.length]}
                tables={zoneTables}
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
            );
          })
        )}
      </div>
    </section>
  );
}

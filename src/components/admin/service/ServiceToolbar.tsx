'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { GridViewIcon, MapsIcon, Move01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { FILTER_CHIP_CLS } from '@/components/admin/shared/FilterChips';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { STATUS_DOT } from './service-status-meta';
import type { ServiceTableStatus, ServiceTableVM } from './service.types';
import type { Zone } from '@/types/admin.types';

export type ServiceViewMode = 'grid' | 'plan';

const ALL_TAB = 'all';
const FILTERABLE: Array<'free' | 'occupied'> = ['free', 'occupied'];

export interface ServiceToolbarLabels {
  allTab: string;
  roomsAria: string;
  viewAria: string;
  statusFilterAria: string;
  gridMode: string;
  planMode: string;
  searchPlaceholder: string;
  free: string;
  occupied: string;
  editLayout: string;
  exitEditLayout: string;
}

interface Props {
  zones: Zone[];
  tables: ServiceTableVM[];
  activeZoneId: string | null;
  statusFilters: ServiceTableStatus[];
  search: string;
  viewMode: ServiceViewMode;
  planEditMode: boolean;
  labels: ServiceToolbarLabels;
  onZoneChange: (zoneId: string | null) => void;
  onStatusFilters: (next: ServiceTableStatus[]) => void;
  onSearch: (value: string) => void;
  onViewMode: (mode: ServiceViewMode) => void;
  onTogglePlanEdit: () => void;
}

/** Onglets par salle avec compteurs, recherche, filtres Libre / Occupee, bascule Grille / Plan. */
export function ServiceToolbar({
  zones,
  tables,
  activeZoneId,
  statusFilters,
  search,
  viewMode,
  planEditMode,
  labels,
  onZoneChange,
  onStatusFilters,
  onSearch,
  onViewMode,
  onTogglePlanEdit,
}: Props) {
  const count = (zoneId: string | null) => {
    const inZone = tables.filter((t) => zoneId === null || t.table.zone_id === zoneId);
    return `${inZone.filter((t) => t.status === 'occupied').length}/${inZone.length}`;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ScrollArea type="auto" className="min-w-0 max-w-full pb-3">
          <Tabs
            value={activeZoneId ?? ALL_TAB}
            onValueChange={(v) => onZoneChange(v === ALL_TAB ? null : v)}
          >
            <TabsList aria-label={labels.roomsAria} className="w-max">
              <TabsTrigger value={ALL_TAB} className="gap-1.5">
                {labels.allTab}
                <Badge variant="secondary" className="px-1.5 py-0">
                  {count(null)}
                </Badge>
              </TabsTrigger>
              {zones.map((zone) => (
                <TabsTrigger key={zone.id} value={zone.id} className="gap-1.5">
                  {zone.name}
                  <Badge variant="secondary" className="px-1.5 py-0">
                    {count(zone.id)}
                  </Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {viewMode === 'plan' && (
            <Button
              type="button"
              variant={planEditMode ? 'default' : 'outline'}
              onClick={onTogglePlanEdit}
              aria-pressed={planEditMode}
            >
              <HugeiconsIcon icon={Move01Icon} size={16} strokeWidth={1.5} />
              {planEditMode ? labels.exitEditLayout : labels.editLayout}
            </Button>
          )}
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={viewMode}
            onValueChange={(v) => v && onViewMode(v as ServiceViewMode)}
            aria-label={labels.viewAria}
          >
            <ToggleGroupItem value="grid" className={FILTER_CHIP_CLS}>
              <HugeiconsIcon icon={GridViewIcon} size={16} strokeWidth={1.5} />
              {labels.gridMode}
            </ToggleGroupItem>
            <ToggleGroupItem value="plan" className={FILTER_CHIP_CLS}>
              <HugeiconsIcon icon={MapsIcon} size={16} strokeWidth={1.5} />
              {labels.planMode}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1 sm:max-w-xs">
          <HugeiconsIcon
            icon={Search01Icon}
            size={16}
            strokeWidth={1.5}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-app-text-muted"
          />
          <Input
            data-service-search-input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={labels.searchPlaceholder}
            aria-label={labels.searchPlaceholder}
            className="pl-8 text-base md:pr-8 md:text-sm"
          />
          {/* Le raccourci F existe deja (focus sur la recherche, ServiceManager). */}
          <Kbd className="absolute right-2 top-1/2 hidden -translate-y-1/2 md:inline-flex">F</Kbd>
        </div>
        <ToggleGroup
          type="multiple"
          variant="outline"
          size="sm"
          value={statusFilters}
          onValueChange={(next) => onStatusFilters(next as ServiceTableStatus[])}
          aria-label={labels.statusFilterAria}
        >
          {FILTERABLE.map((status) => (
            <ToggleGroupItem key={status} value={status} className={FILTER_CHIP_CLS}>
              <span className={cn('size-1.5 rounded-full', STATUS_DOT[status])} aria-hidden />
              {labels[status]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    </div>
  );
}

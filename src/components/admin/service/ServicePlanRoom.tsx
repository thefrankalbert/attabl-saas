'use client';

import { useRef } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { RotateLeft01Icon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { ServicePlanTable, type ServicePlanTableLabels } from './ServicePlanTable';
import { ServiceStatusBadge } from './ServiceStatusBadge';
import { defaultPlanPosition, planExtent, planTableSize } from './service-plan-layout';
import { usePlanDrag } from './use-plan-drag';
import { usePlanPositions } from './use-plan-positions';
import type { ServiceTableVM } from './service.types';
import type { Zone } from '@/types/admin.types';

export interface ServicePlanRoomLabels extends ServicePlanTableLabels {
  editModeHint: string;
  resetLayout: string;
}

interface Props {
  tenantId: string;
  zone: Zone;
  tables: ServiceTableVM[];
  now: number;
  selectedId: string | null;
  dragOverId: string | null;
  editMode: boolean;
  labels: ServicePlanRoomLabels;
  onSelect: (tableId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
}

/**
 * Plan d'une salle: la salle dessinee dans une Card, tables placees librement.
 * Les positions (pixels, coin haut gauche) sont lues et ecrites par
 * `usePlanPositions`, au meme format et a la meme cle qu'avant. Le plan defile
 * horizontalement dans sa ScrollArea plutot que de deborder de la page.
 */
export function ServicePlanRoom({
  tenantId,
  zone,
  tables,
  now,
  selectedId,
  dragOverId,
  editMode,
  labels,
  onSelect,
  onDragOver,
  onDragLeave,
  onDrop,
}: Props) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const { positions, setPosition, reset } = usePlanPositions(tenantId, zone.id);
  const drag = usePlanDrag(editMode, canvasRef, setPosition);

  const placed = tables.map((vm, index) => {
    const saved = positions[vm.table.id] ?? defaultPlanPosition(index);
    const live = drag.live && drag.live.tableId === vm.table.id ? drag.live : null;
    return { vm, position: { x: live?.x ?? saved.x, y: live?.y ?? saved.y } };
  });
  const extent = planExtent(
    placed.map(({ vm, position }) => {
      const { w, h } = planTableSize(vm.table.capacity);
      return { ...position, w, h };
    }),
  );

  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-3">
        <CardTitle className="text-base">{zone.name}</CardTitle>
        {editMode && (
          <Badge variant="info" className="ml-1">
            {labels.editModeHint}
          </Badge>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <ServiceStatusBadge status="free" labels={labels} />
          <ServiceStatusBadge status="occupied" labels={labels} />
          {editMode && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={reset}
              title={labels.resetLayout}
              aria-label={labels.resetLayout}
            >
              <HugeiconsIcon icon={RotateLeft01Icon} size={16} strokeWidth={1.5} />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="w-full">
          <div
            ref={canvasRef}
            style={{ minWidth: extent.width, height: extent.height }}
            className={cn(
              'relative w-full border-t border-app-border bg-app-bg',
              editMode && 'border-dashed',
            )}
          >
            {placed.map(({ vm, position }) => (
              <ServicePlanTable
                key={vm.table.id}
                vm={vm}
                position={position}
                now={now}
                selected={selectedId === vm.table.id}
                dragOver={dragOverId === vm.table.id}
                editMode={editMode}
                labels={labels}
                onSelect={onSelect}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                onPointerDown={drag.onPointerDown}
                onPointerMove={drag.onPointerMove}
                onPointerUp={drag.onPointerUp}
              />
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

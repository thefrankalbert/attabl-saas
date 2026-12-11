'use client';

import type { DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useCanManageFloor } from '@/hooks/usePermissions';
import { getElapsedMinutes } from './service-status';
import { STATUS_PLAN_CLS, statusLabel, type ServiceStatusLabels } from './service-status-meta';
import { planTableSize } from './service-plan-layout';
import type { PlanPosition } from './use-plan-positions';
import type { ServiceTableVM } from './service.types';

export interface ServicePlanTableLabels extends ServiceStatusLabels {
  seatsShort: string;
  minShort: string;
  tableAria: (name: string) => string;
}

interface Props {
  vm: ServiceTableVM;
  position: PlanPosition;
  now: number;
  selected: boolean;
  dragOver: boolean;
  editMode: boolean;
  labels: ServicePlanTableLabels;
  onSelect: (tableId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
  onPointerDown: (
    e: ReactPointerEvent<HTMLElement>,
    tableId: string,
    origin: PlanPosition,
    size: { w: number; h: number },
  ) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * Une table du plan: un Button shadcn, rond jusqu'a 4 couverts, carre arrondi au-dessus,
 * colore par statut. Seule sa position (left/top en pixels) est dynamique. Toucher ouvre
 * le detail; en mode edition, glisser deplace la table; deposer un serveur l'assigne.
 */
export function ServicePlanTable({
  vm,
  position,
  now,
  selected,
  dragOver,
  editMode,
  labels,
  onSelect,
  onDragOver,
  onDragLeave,
  onDrop,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: Props) {
  const { table, status, since } = vm;
  const canAssign = useCanManageFloor();
  const size = planTableSize(table.capacity);
  const displayId = table.display_name || table.table_number;

  const handleDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const serverId = e.dataTransfer.getData('text/server-id');
    onDragLeave(table.id);
    if (serverId && canAssign) onDrop(table.id, serverId);
  };

  return (
    <Button
      type="button"
      variant="outline"
      aria-label={`${labels.tableAria(displayId)}, ${statusLabel(status, labels)}`}
      aria-pressed={selected}
      style={{ left: position.x, top: position.y }}
      onClick={() => {
        if (!editMode) onSelect(table.id);
      }}
      onPointerDown={(e) => onPointerDown(e, table.id, position, size)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver(table.id);
      }}
      onDragLeave={() => onDragLeave(table.id)}
      onDrop={handleDrop}
      className={cn(
        'absolute h-auto flex-col gap-0 p-1',
        size.cls,
        STATUS_PLAN_CLS[status],
        editMode && 'cursor-move touch-none',
        selected && 'ring-2 ring-ring',
        dragOver && 'ring-2 ring-status-info',
      )}
    >
      <span className="max-w-full truncate text-sm font-semibold">{displayId}</span>
      <span className="text-[11px] font-normal">
        {since && status === 'occupied'
          ? `${getElapsedMinutes(since, now)} ${labels.minShort}`
          : `${table.capacity} ${labels.seatsShort}`}
      </span>
    </Button>
  );
}

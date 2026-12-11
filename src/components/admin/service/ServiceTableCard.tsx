'use client';

import type { DragEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Clock01Icon,
  DoorOpenIcon,
  UserAdd01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useCanManageFloor } from '@/hooks/usePermissions';
import { ServiceServerAvatar } from './ServiceServerAvatar';
import { ServiceStatusBadge } from './ServiceStatusBadge';
import { getElapsedMinutes } from './service-status';
import type { ServiceStatusLabels } from './service-status-meta';
import type { ServiceServerVM, ServiceTableVM } from './service.types';

export interface ServiceTableCardLabels extends ServiceStatusLabels {
  seatsShort: string;
  dropServerHint: string;
  noServerAssigned: string;
  release: string;
  releaseAria: string;
  tableAria: (name: string) => string;
  sinceMinutes: (min: number) => string;
}

interface Props {
  vm: ServiceTableVM;
  /** Horodatage courant (ms), rafraichi chaque minute par le gestionnaire. */
  now: number;
  selected: boolean;
  dragOver: boolean;
  serverVM: ServiceServerVM | undefined;
  labels: ServiceTableCardLabels;
  onSelect: (tableId: string) => void;
  onRelease: (assignmentId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
}

/**
 * Carte d'une table (vue Grille). Le titre est un vrai Button dont le
 * pseudo-element couvre toute la carte (toucher n'importe ou ouvre le detail);
 * "Liberer" est un Button frere, jamais imbrique. La carte est la zone de depot
 * d'un serveur glisse depuis le panneau lateral.
 */
export function ServiceTableCard({
  vm,
  now,
  selected,
  dragOver,
  serverVM,
  labels,
  onSelect,
  onRelease,
  onDragOver,
  onDragLeave,
  onDrop,
}: Props) {
  const { table, status, assignment, since } = vm;
  const canAssign = useCanManageFloor();
  const displayId = table.display_name || table.table_number;
  const serverName = serverVM?.server.full_name ?? null;

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    onDragOver(table.id);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const serverId = e.dataTransfer.getData('text/server-id');
    onDragLeave(table.id);
    if (serverId && canAssign) onDrop(table.id, serverId);
  };

  return (
    <Card
      onDragOver={handleDragOver}
      onDragLeave={() => onDragLeave(table.id)}
      onDrop={handleDrop}
      className={cn(
        'relative flex min-w-0 flex-col transition-colors',
        selected && 'ring-2 ring-ring',
        dragOver && 'border-status-info bg-status-info-bg',
      )}
    >
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-2">
        <CardTitle className="min-w-0 text-base">
          <Button
            type="button"
            variant="ghost"
            aria-label={labels.tableAria(displayId)}
            aria-pressed={selected}
            onClick={() => onSelect(table.id)}
            className="h-auto min-h-11 max-w-full justify-start rounded-lg px-0 py-0 text-base font-semibold text-app-text hover:bg-transparent after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            <span className="truncate">{displayId}</span>
          </Button>
        </CardTitle>
        <ServiceStatusBadge status={status} labels={labels} />
      </CardHeader>

      <CardContent className="space-y-2 p-4 pt-0">
        <p className="flex items-center gap-1.5 text-sm text-app-text-muted">
          <HugeiconsIcon icon={UserGroupIcon} size={16} strokeWidth={1.5} />
          {table.capacity} {labels.seatsShort}
        </p>
        {serverVM ? (
          <p className="flex min-w-0 items-center gap-2 text-sm text-app-text">
            <ServiceServerAvatar name={serverName} />
            <span className="truncate">{serverName ?? '-'}</span>
          </p>
        ) : canAssign ? (
          <div className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-dashed border-app-border px-2 text-sm text-app-text-muted">
            <HugeiconsIcon icon={UserAdd01Icon} size={16} strokeWidth={1.5} />
            <span className="truncate">{labels.dropServerHint}</span>
          </div>
        ) : (
          <p className="text-sm text-app-text-muted">{labels.noServerAssigned}</p>
        )}
      </CardContent>

      {(since && status === 'occupied') || (assignment && canAssign) ? (
        <CardFooter className="mt-auto flex-col items-stretch gap-2 p-4 pt-0">
          {since && status === 'occupied' && (
            <span className="flex items-center gap-1.5 text-xs text-app-text-muted">
              <HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.5} />
              {labels.sinceMinutes(getElapsedMinutes(since, now))}
            </span>
          )}
          {assignment && canAssign && (
            <Button
              type="button"
              variant="outline"
              aria-label={labels.releaseAria}
              onClick={() => onRelease(assignment.id)}
              className="relative z-10 h-11 w-full"
            >
              <HugeiconsIcon icon={DoorOpenIcon} size={16} strokeWidth={1.5} />
              {labels.release}
            </Button>
          )}
        </CardFooter>
      ) : null}
    </Card>
  );
}

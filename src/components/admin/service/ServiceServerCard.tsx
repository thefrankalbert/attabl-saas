'use client';

import { useState } from 'react';
import type { DragEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { DragDropVerticalIcon, FilterHorizontalIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useCanManageFloor } from '@/hooks/usePermissions';
import { ServiceServerAvatar } from './ServiceServerAvatar';
import type { ServiceServerVM } from './service.types';

export interface ServiceServerCardLabels {
  availableStatus: string;
  tablesPlural: (n: number) => string;
  postesName: (postes: readonly string[] | undefined) => string;
  filteredByServerLabel: (name: string) => string;
}

interface Props {
  vm: ServiceServerVM;
  highlighted: boolean;
  labels: ServiceServerCardLabels;
  onHighlight: (serverId: string | null) => void;
}

/**
 * Un serveur du panneau lateral. La carte se glisse sur une table pour l'assigner
 * (reserve au gerant); le bouton filtre le plan sur ses tables.
 */
export function ServiceServerCard({ vm, highlighted, labels, onHighlight }: Props) {
  const [dragging, setDragging] = useState(false);
  const canAssign = useCanManageFloor();
  const name = vm.server.full_name ?? '-';
  const hasTables = vm.assignedTables.length > 0;

  const handleDragStart = (e: DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/server-id', vm.server.id);
    e.dataTransfer.effectAllowed = 'move';
    setDragging(true);
  };

  return (
    <Card
      draggable={canAssign}
      onDragStart={canAssign ? handleDragStart : undefined}
      onDragEnd={() => setDragging(false)}
      className={cn(
        'flex items-center gap-2.5 p-2 shadow-none',
        canAssign && 'cursor-grab active:cursor-grabbing',
        highlighted && 'ring-2 ring-ring',
        dragging && 'opacity-50',
      )}
    >
      <ServiceServerAvatar name={vm.server.full_name} className="size-8" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-app-text">{name}</p>
        <p className="truncate text-xs text-app-text-muted">
          {labels.postesName(vm.server.postes)}
        </p>
        {hasTables && (
          <p className="truncate text-xs text-app-text-secondary">{vm.assignedTables.join(', ')}</p>
        )}
      </div>
      <Badge variant={hasTables ? 'success' : 'secondary'} className="shrink-0">
        {hasTables ? labels.tablesPlural(vm.assignedTables.length) : labels.availableStatus}
      </Badge>
      {hasTables && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={highlighted}
          aria-label={labels.filteredByServerLabel(name)}
          title={labels.filteredByServerLabel(name)}
          onClick={() => onHighlight(highlighted ? null : vm.server.id)}
          className="shrink-0"
        >
          <HugeiconsIcon icon={FilterHorizontalIcon} size={16} strokeWidth={1.5} />
        </Button>
      )}
      {canAssign && (
        <HugeiconsIcon
          icon={DragDropVerticalIcon}
          size={16}
          strokeWidth={1.5}
          className="shrink-0 text-app-text-muted"
          aria-hidden
        />
      )}
    </Card>
  );
}

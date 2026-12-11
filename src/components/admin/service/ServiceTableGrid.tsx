'use client';

import { ServiceTableCard, type ServiceTableCardLabels } from './ServiceTableCard';
import type { ServiceServerVM, ServiceTableVM } from './service.types';

export interface ServiceTableGridLabels extends ServiceTableCardLabels {
  occupiedSummary: string;
  freeSummary: string;
  reservedSummary: string;
}

interface Props {
  zoneName: string;
  zoneTag?: string | null;
  tables: ServiceTableVM[];
  now: number;
  selectedId: string | null;
  dragOverId: string | null;
  serverById: Map<string, ServiceServerVM>;
  labels: ServiceTableGridLabels;
  onSelect: (tableId: string) => void;
  onRelease: (assignmentId: string) => void;
  onDragOver: (tableId: string) => void;
  onDragLeave: (tableId: string) => void;
  onDrop: (tableId: string, serverId: string) => void;
}

/** Une salle en vue Grille: titre avec son resume, puis une carte par table. */
export function ServiceTableGrid({
  zoneName,
  zoneTag,
  tables,
  now,
  selectedId,
  dragOverId,
  serverById,
  labels,
  onSelect,
  onRelease,
  onDragOver,
  onDragLeave,
  onDrop,
}: Props) {
  const occ = tables.filter((t) => t.status === 'occupied').length;
  const free = tables.filter((t) => t.status === 'free').length;
  const reserved = tables.filter((t) => t.status === 'reserved').length;

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="min-w-0 truncate text-base font-semibold text-app-text">
          {zoneName}
          {zoneTag && (
            <span className="ml-2 text-sm font-normal text-app-text-muted">{zoneTag}</span>
          )}
        </h2>
        <p className="text-sm text-app-text-muted">
          {occ}/{tables.length} {labels.occupiedSummary} - {free} {labels.freeSummary}
          {reserved > 0 && ` - ${reserved} ${labels.reservedSummary}`}
        </p>
      </header>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
        {tables.map((vm) => (
          <ServiceTableCard
            key={vm.table.id}
            vm={vm}
            now={now}
            selected={selectedId === vm.table.id}
            dragOver={dragOverId === vm.table.id}
            serverVM={vm.assignment ? serverById.get(vm.assignment.server_id) : undefined}
            labels={labels}
            onSelect={onSelect}
            onRelease={onRelease}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          />
        ))}
      </div>
    </section>
  );
}

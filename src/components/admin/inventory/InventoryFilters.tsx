'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type InventoryFilterStatus = 'all' | 'low' | 'out' | 'ok';

interface InventoryFiltersProps {
  filterStatus: InventoryFilterStatus;
  setFilterStatus: (status: InventoryFilterStatus) => void;
  lowCount: number;
  outCount: number;
  okCount: number;
  totalCount: number;
}

/** Puces de niveau de stock avec leur compteur exact (toute la liste est en memoire). */
export default function InventoryFilters({
  filterStatus,
  setFilterStatus,
  lowCount,
  outCount,
  okCount,
  totalCount,
}: InventoryFiltersProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const chips: { status: InventoryFilterStatus; label: string; count: number }[] = [
    { status: 'all', label: tc('all'), count: totalCount },
    { status: 'out', label: t('rupture'), count: outCount },
    { status: 'low', label: t('lowStock'), count: lowCount },
    { status: 'ok', label: t('stockOk'), count: okCount },
  ];
  return (
    <div className="min-w-0 overflow-x-auto scrollbar-hide">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={filterStatus}
        // Radix renvoie '' quand on reclique la puce active: retour a "Tous".
        onValueChange={(next) => setFilterStatus((next || 'all') as InventoryFilterStatus)}
        aria-label={t('filterByLevel')}
        className="w-max"
      >
        {chips.map(({ status, label, count }) => (
          <ToggleGroupItem
            key={status}
            value={status}
            className="flex-none gap-1.5 border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
          >
            {label}
            <Badge variant="secondary" className="px-1.5 py-0 text-[11px] tabular-nums">
              {count}
            </Badge>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

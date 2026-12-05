'use client';

import { useTranslations } from 'next-intl';
import { FilterChips } from '@/components/admin/shared/FilterChips';
import type { StockLevel } from '@/lib/inventory/stock-level';

interface InventoryFiltersProps {
  /** Niveaux actifs, combinables; vide = tous les produits. */
  levels: StockLevel[];
  setLevels: (levels: StockLevel[]) => void;
  lowCount: number;
  outCount: number;
  okCount: number;
}

/** Puces de niveau de stock combinables, avec leur compteur exact (toute la liste est en memoire). */
export default function InventoryFilters({
  levels,
  setLevels,
  lowCount,
  outCount,
  okCount,
}: InventoryFiltersProps) {
  const t = useTranslations('inventory');
  return (
    <FilterChips
      options={[
        { value: 'out', label: t('rupture'), count: outCount, tone: 'error' },
        { value: 'low', label: t('lowStock'), count: lowCount, tone: 'warning' },
        { value: 'ok', label: t('stockOk'), count: okCount },
      ]}
      value={levels}
      onChange={setLevels}
      ariaLabel={t('filterByLevel')}
      clearLabel={t('clearFilters')}
    />
  );
}

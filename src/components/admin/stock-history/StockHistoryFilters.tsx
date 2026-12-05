import { FilterChips } from '@/components/admin/shared/FilterChips';
import type { MovementType } from '@/types/inventory.types';

interface StockHistoryFiltersProps {
  filters: { value: MovementType; label: string }[];
  filterTypes: MovementType[];
  onChange: (value: MovementType[]) => void;
  ariaLabel: string;
  clearLabel: string;
}

/** Puces de type de mouvement combinables. Pas de compteur: la liste est chargee par pages. */
export default function StockHistoryFilters({
  filters,
  filterTypes,
  onChange,
  ariaLabel,
  clearLabel,
}: StockHistoryFiltersProps) {
  return (
    <FilterChips
      options={filters}
      value={filterTypes}
      onChange={onChange}
      ariaLabel={ariaLabel}
      clearLabel={clearLabel}
    />
  );
}

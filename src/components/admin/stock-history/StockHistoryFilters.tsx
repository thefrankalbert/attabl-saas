import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { MovementType } from '@/types/inventory.types';

interface StockHistoryFiltersProps {
  filters: { value: MovementType | 'all'; label: string }[];
  filterType: MovementType | 'all';
  onSelect: (value: MovementType | 'all') => void;
  ariaLabel: string;
}

/** Puces de type de mouvement (une seule active). Pas de compteur: la liste est chargee par pages. */
export default function StockHistoryFilters({
  filters,
  filterType,
  onSelect,
  ariaLabel,
}: StockHistoryFiltersProps) {
  return (
    <div className="min-w-0 overflow-x-auto scrollbar-hide">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={filterType}
        // Radix renvoie '' quand on reclique la puce active: retour a "Tous".
        onValueChange={(next) => onSelect((next || 'all') as MovementType | 'all')}
        aria-label={ariaLabel}
        className="w-max"
      >
        {filters.map((f) => (
          <ToggleGroupItem
            key={f.value}
            value={f.value}
            className="flex-none border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
          >
            {f.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

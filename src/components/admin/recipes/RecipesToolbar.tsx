'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Search01Icon, Upload01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { RecipeFilter } from './types';

interface RecipesToolbarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  filterRecipe: RecipeFilter;
  onFilterChange: (value: RecipeFilter) => void;
  canEdit: boolean;
  onImportClick: () => void;
  /** Nombre de plats par filtre (toute la liste est en memoire). */
  counts: Record<RecipeFilter, number>;
}

export default function RecipesToolbar({
  searchQuery,
  onSearchChange,
  filterRecipe,
  onFilterChange,
  canEdit,
  onImportClick,
  counts,
}: RecipesToolbarProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const ti = useTranslations('inventoryImport');

  return (
    /* Toolbar on its own row (never crushes the title, like StockHistory) */
    // md:flex-wrap: tout sur une ligne, la recherche tombait a 50 px et
    // "Importer fiches techniques" etait coupe (768 et 1024 px).
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
      <div className="relative w-full md:w-auto md:min-w-48 md:max-w-xs md:shrink-0">
        <HugeiconsIcon
          icon={Search01Icon}
          size={16}
          strokeWidth={1.5}
          className="absolute left-2.5 top-2.5 text-app-text-muted"
        />
        <Input
          data-search-input
          placeholder={t('searchDish')}
          className="pl-9"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <div className="min-w-0 overflow-x-auto scrollbar-hide">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filterRecipe}
          // Radix renvoie '' quand on reclique la puce active: retour a "Tous".
          onValueChange={(next) => onFilterChange((next || 'all') as RecipeFilter)}
          aria-label={t('filterByRecipe')}
          className="w-max"
        >
          {(['all', 'with', 'without'] as const).map((f) => (
            <ToggleGroupItem
              key={f}
              value={f}
              className="flex-none gap-1.5 border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
            >
              {f === 'all' ? tc('all') : f === 'with' ? t('hasRecipe') : t('noRecipe')}
              <Badge variant="secondary" className="px-1.5 py-0 text-[11px] tabular-nums">
                {counts[f]}
              </Badge>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {/* The filled workbook: edit in Excel, then re-import (round trip). */}
      <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap lg:ml-auto">
        <a href="/api/recipe-import" download>
          <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
          {ti('downloadRecipes')}
        </a>
      </Button>

      {canEdit && (
        <Button
          variant="outline"
          size="sm"
          onClick={onImportClick}
          className="shrink-0 whitespace-nowrap"
        >
          <HugeiconsIcon icon={Upload01Icon} size={16} strokeWidth={1.5} />
          {t('importTechnicalSheets')}
        </Button>
      )}
    </div>
  );
}

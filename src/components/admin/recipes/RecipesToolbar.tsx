'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Search01Icon, Upload01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { FilterChips } from '@/components/admin/shared/FilterChips';
import type { RecipeFilter } from './types';

interface RecipesToolbarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  filterRecipe: RecipeFilter[];
  onFilterChange: (value: RecipeFilter[]) => void;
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
  const ti = useTranslations('inventoryImport');
  const terms = useSegmentTerms();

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
          placeholder={terms.searchItem}
          aria-label={terms.searchItem}
          className="pl-9"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <FilterChips
        options={[
          { value: 'with', label: t('hasRecipe'), count: counts.with },
          { value: 'without', label: t('noRecipe'), count: counts.without },
        ]}
        value={filterRecipe}
        onChange={onFilterChange}
        ariaLabel={t('filterByRecipe')}
        clearLabel={t('clearFilters')}
      />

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

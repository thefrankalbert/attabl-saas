'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, CircleIcon, Search01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress, ProgressLabel } from '@/components/shared/progress';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { progressPercent } from '@/lib/inventory/progress';
import { cn } from '@/lib/utils';
import type { MenuItem } from './types';

interface RecipeDishListProps {
  filteredItems: MenuItem[];
  itemsWithRecipes: Set<string>;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  /** Fiches faites sur l'ensemble des plats (hors filtre): la barre de progression. */
  coverage: { done: number; total: number };
}

export default function RecipeDishList({
  filteredItems,
  itemsWithRecipes,
  selectedItemId,
  onSelectItem,
  coverage,
}: RecipeDishListProps) {
  const t = useTranslations('inventory');
  const percent = progressPercent(coverage.done, coverage.total);

  return (
    <Card className="flex-1 min-w-0 overflow-hidden lg:flex lg:flex-col lg:min-h-0">
      {percent !== null && (
        <div className="shrink-0 border-b border-app-border px-4 py-3">
          <Progress value={percent} className="gap-1.5 [&_[data-slot=progress-track]]:h-1.5">
            <ProgressLabel className="text-xs font-normal text-app-text-secondary tabular-nums">
              {t('recipesCoverage', { done: coverage.done, total: coverage.total, percent })}
            </ProgressLabel>
          </Progress>
        </div>
      )}
      <div className="max-h-[420px] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto divide-y divide-app-border">
        {filteredItems.map((item) => {
          const hasRecipe = itemsWithRecipes.has(item.id);
          const isSelected = selectedItemId === item.id;

          return (
            <Button
              key={item.id}
              variant="ghost"
              onClick={() => onSelectItem(item.id)}
              className={cn(
                'w-full text-left px-4 py-3 h-auto flex items-center gap-3 transition-colors rounded-none',
                isSelected ? 'bg-accent-muted' : 'hover:bg-app-bg',
              )}
            >
              {hasRecipe ? (
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  size={16}
                  strokeWidth={1.5}
                  aria-hidden
                  className="shrink-0 text-status-success"
                />
              ) : (
                <HugeiconsIcon
                  icon={CircleIcon}
                  size={16}
                  strokeWidth={1.5}
                  aria-hidden
                  className="shrink-0 text-app-text-muted/60"
                />
              )}
              <span className="sr-only">{hasRecipe ? t('hasRecipe') : t('noRecipe')}</span>
              <p
                className={cn(
                  // Deux lignes au lieu d'une coupe: a 1024 px la liste coupait
                  // "Brochettes d'agneau, fr..." sans moyen de lire la suite.
                  'min-w-0 flex-1 line-clamp-2 whitespace-normal break-words text-sm leading-snug',
                  isSelected ? 'font-semibold text-accent' : 'font-medium text-app-text',
                )}
              >
                {item.name}
              </p>
            </Button>
          );
        })}
        {filteredItems.length === 0 && (
          <div className="p-4">
            <AdminEmptyState
              icon={Search01Icon}
              title={t('noDishFound')}
              description={t('noDishFoundDesc')}
              compact
            />
          </div>
        )}
      </div>
    </Card>
  );
}

'use client';

import type { RefObject } from 'react';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  BookOpenCheckIcon,
  Package01Icon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useStockTranslations } from '@/hooks/useStockTranslations';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import type { Ingredient } from '@/types/inventory.types';
import RecipeLineRow from './RecipeLineRow';
import type { MenuItem, RecipeLine } from './types';

interface RecipeEditorPanelProps {
  panelRef: RefObject<HTMLDivElement | null>;
  selectedItemId: string | null;
  selectedItem: MenuItem | undefined;
  loadingRecipe: boolean;
  recipeLines: RecipeLine[];
  ingredients: Ingredient[];
  usedIngredientIds: Set<string>;
  canEdit: boolean;
  inventoryHref: string;
  saving: boolean;
  onUpdateLine: (lineId: string, field: string, value: string | number | '') => void;
  onRemoveLine: (lineId: string) => void;
  onAddLine: () => void;
  onSave: () => void;
}

export default function RecipeEditorPanel({
  panelRef,
  selectedItemId,
  selectedItem,
  loadingRecipe,
  recipeLines,
  ingredients,
  usedIngredientIds,
  canEdit,
  inventoryHref,
  saving,
  onUpdateLine,
  onRemoveLine,
  onAddLine,
  onSave,
}: RecipeEditorPanelProps) {
  const t = useStockTranslations('inventory');
  const tc = useTranslations('common');

  return (
    <Card
      ref={panelRef}
      className="w-full lg:w-[26rem] shrink-0 overflow-hidden lg:flex lg:flex-col lg:min-h-0"
    >
      {selectedItemId && selectedItem ? (
        <div className="flex flex-col h-full lg:min-h-0">
          <div className="px-4 py-3 border-b border-app-border bg-app-bg">
            <h3 className="font-bold text-sm text-app-text break-words">
              <span className="sr-only">{t('recipeFor')} </span>
              {selectedItem.name}
            </h3>
          </div>

          {loadingRecipe ? (
            <div className="p-8 text-center text-app-text-secondary">{tc('loading')}</div>
          ) : (
            <div className="flex-1 min-h-0 p-4 space-y-4 overflow-y-auto max-h-[320px] lg:max-h-none">
              {recipeLines.map((line) => (
                <RecipeLineRow
                  key={line.lineId}
                  line={line}
                  ingredients={ingredients}
                  recipeLines={recipeLines}
                  usedIngredientIds={usedIngredientIds}
                  canEdit={canEdit}
                  onUpdateLine={onUpdateLine}
                  onRemoveLine={onRemoveLine}
                />
              ))}

              {recipeLines.length === 0 && (
                <p className="text-sm text-app-text-secondary text-center py-4">
                  {t('noIngredientDefined')}
                </p>
              )}

              {canEdit &&
                (ingredients.length === 0 ? (
                  <AdminEmptyState
                    compact
                    icon={Package01Icon}
                    title={t('addProductsFirst')}
                    action={
                      <Button variant="outline" size="sm" asChild>
                        <Link href={inventoryHref}>{t('goToInventory')}</Link>
                      </Button>
                    }
                  />
                ) : (
                  <Button variant="outline" size="sm" onClick={onAddLine} className="w-full">
                    <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                    {t('addIngredient2')}
                  </Button>
                ))}
            </div>
          )}

          {canEdit && (
            <div className="px-4 py-3 border-t border-app-border bg-app-bg">
              <Button onClick={onSave} disabled={saving} variant="default" className="w-full">
                <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={1.5} />
                {saving ? t('saving') : tc('save')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex h-full flex-col justify-center p-4">
          <AdminEmptyState
            icon={BookOpenCheckIcon}
            title={t('selectDish')}
            description={t('defineRecipe')}
            className="border-0"
          />
        </div>
      )}
    </Card>
  );
}

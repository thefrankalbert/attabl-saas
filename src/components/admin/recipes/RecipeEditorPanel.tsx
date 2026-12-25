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
import type { MenuItem, RecipeLine, RecipeScope } from './types';

interface RecipeEditorPanelProps {
  panelRef: RefObject<HTMLDivElement | null>;
  selectedItemId: string | null;
  selectedItem: MenuItem | undefined;
  loadingRecipe: boolean;
  recipeLines: RecipeLine[];
  /** Base du plat, puis une section par taille et par supplement. */
  scopes: RecipeScope[];
  ingredients: Ingredient[];
  usedByScope: Map<string, Set<string>>;
  canEdit: boolean;
  inventoryHref: string;
  saving: boolean;
  /** Faux pendant le chargement ou apres un echec: rien a enregistrer. */
  recipeLoaded: boolean;
  onUpdateLine: (lineId: string, field: string, value: string | number | '') => void;
  onRemoveLine: (lineId: string) => void;
  onAddLine: (scope: string) => void;
  onSave: () => void;
}

export default function RecipeEditorPanel({
  panelRef,
  selectedItemId,
  selectedItem,
  loadingRecipe,
  recipeLines,
  scopes,
  ingredients,
  usedByScope,
  canEdit,
  inventoryHref,
  saving,
  recipeLoaded,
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
              {scopes.map((scope) => {
                const lines = recipeLines.filter((line) => line.scope === scope.key);
                // Un plat sans taille ni supplement garde l'ecran d'avant.
                const titled = scopes.length > 1;
                return (
                  <section key={scope.key} className="space-y-4">
                    {titled && (
                      <div>
                        <h4 className="text-sm font-semibold text-app-text">
                          {scope.kind === 'base'
                            ? t('recipeBaseSection')
                            : scope.kind === 'size'
                              ? t('recipeSizeSection', { name: scope.name })
                              : t('recipeSupplementSection', { name: scope.name })}
                        </h4>
                        <p className="text-xs text-app-text-secondary">
                          {scope.kind === 'base'
                            ? t('recipeBaseHint')
                            : scope.kind === 'size'
                              ? t('recipeSizeHint')
                              : t('recipeSupplementHint')}
                        </p>
                      </div>
                    )}
                    {lines.map((line) => (
                      <RecipeLineRow
                        key={line.lineId}
                        line={line}
                        ingredients={ingredients}
                        recipeLines={lines}
                        usedIngredientIds={usedByScope.get(scope.key) ?? new Set<string>()}
                        canEdit={canEdit}
                        onUpdateLine={onUpdateLine}
                        onRemoveLine={onRemoveLine}
                      />
                    ))}
                    {lines.length === 0 && (
                      <p className="text-sm text-app-text-secondary text-center py-4">
                        {t('noIngredientDefined')}
                      </p>
                    )}
                    {canEdit && ingredients.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onAddLine(scope.key)}
                        className="w-full"
                      >
                        <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                        {t('addIngredient2')}
                      </Button>
                    )}
                  </section>
                );
              })}
              {canEdit && ingredients.length === 0 && (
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
              )}
            </div>
          )}

          {canEdit && (
            <div className="px-4 py-3 border-t border-app-border bg-app-bg">
              <Button
                onClick={onSave}
                disabled={saving || !recipeLoaded}
                variant="default"
                className="w-full"
              >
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

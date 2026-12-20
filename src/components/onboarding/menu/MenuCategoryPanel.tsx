'use client';

import { PlusSignIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { Card, CardFooter } from '@/components/ui/card';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TabsContent } from '@/components/ui/tabs';
import { formatCurrency } from '@/lib/utils/currency';

import { Ico } from '../onboarding-ui';
import { sameCategoryName } from './category-suggestions';
import { MenuItemRow } from './MenuItemRow';
import type { Category } from './menu-data';
import { kindOf } from './menu-presets';

interface MenuCategoryPanelProps {
  category: Category;
  allLabels: Parameters<typeof kindOf>[1];
  showExamples: boolean;
  currency?: string;
  uploadingItemId: string | null;
  updateCategoryName: (categoryId: string, name: string) => void;
  addArticle: (categoryId: string) => void;
  addExample: (categoryId: string, name: string, price: number) => void;
  updateArticle: (
    categoryId: string,
    itemId: string,
    field: 'name' | 'price' | 'imageUrl',
    value: string,
  ) => void;
  deleteArticle: (categoryId: string, itemId: string) => void;
  handleItemPhotoUpload: (categoryId: string, itemId: string, file: File) => void;
}

/** Body of one category tab: name, dishes, add row and one-tap examples. */
export function MenuCategoryPanel({
  category,
  allLabels,
  showExamples,
  currency,
  uploadingItemId,
  updateCategoryName,
  addArticle,
  addExample,
  updateArticle,
  deleteArticle,
  handleItemPhotoUpload,
}: MenuCategoryPanelProps) {
  const t = useTranslations('onboarding');
  const kind = kindOf(category.name, allLabels);
  const examples = showExamples
    ? kind.examples
        .map((ex) => ({ ...ex, name: t(`menuExamples.${ex.key}`) }))
        .filter((ex) => !category.items.some((it) => sameCategoryName(it.name, ex.name)))
    : [];
  const full = category.items.length >= 10;

  return (
    <TabsContent
      value={category.id}
      forceMount
      className="mt-3 grid gap-4 data-[state=inactive]:hidden"
    >
      <Input
        placeholder={t('categoryNamePlaceholder')}
        aria-label={t('categoryNamePlaceholder')}
        value={category.name}
        maxLength={100}
        onChange={(e) => updateCategoryName(category.id, e.target.value)}
        className="font-semibold"
      />

      <Card className="overflow-hidden">
        {category.items.map((item) => (
          <MenuItemRow
            key={item.id}
            categoryId={category.id}
            item={item}
            currency={currency}
            uploadingItemId={uploadingItemId}
            updateArticle={updateArticle}
            deleteArticle={deleteArticle}
            handleItemPhotoUpload={handleItemPhotoUpload}
          />
        ))}
        <CardFooter className="justify-between gap-3 bg-muted/50 px-2 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={full}
            onClick={() => addArticle(category.id)}
          >
            <Ico icon={PlusSignIcon} />
            {t(`menuKinds.${kind.key}`)}
          </Button>
          <span className="pr-2 text-xs tabular-nums text-app-text-secondary">
            {category.items.length} / 10
          </span>
        </CardFooter>
      </Card>
      {full && <p className="text-center text-xs text-app-text-secondary">{t('maxArticles')}</p>}

      {examples.length > 0 && !full && (
        <div className="grid gap-2">
          <p className="text-xs text-app-text-secondary">{t('menuExamplesLabel')}</p>
          <div className="flex flex-wrap gap-2">
            {examples.map((ex) => (
              <Button
                key={ex.key}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-9 gap-2 px-3 py-1.5 text-xs"
                onClick={() => addExample(category.id, ex.name, ex.price)}
              >
                <Ico icon={PlusSignIcon} size={12} />
                {ex.name}
                <span className="tabular-nums text-app-text-secondary">
                  {formatCurrency(ex.price, currency)}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}
    </TabsContent>
  );
}

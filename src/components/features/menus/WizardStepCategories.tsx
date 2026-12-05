'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ChefHatIcon,
  DrinkIcon,
  Loading03Icon,
  PlusSignIcon,
  Restaurant01Icon,
  ShuffleIcon,
} from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { revalidateMenuCache } from '@/lib/revalidate';
import type { Menu, Category, PreparationZone } from '@/types/admin.types';
import { actionCreateCategory } from '@/app/actions/categories';
import { CATEGORY_NAME_MAX } from '@/lib/validations/category.schema';

interface WizardStepCategoriesProps {
  menu: Menu;
  tenantId: string;
  categories: Category[];
  onCategoryCreated: (category: Category) => void;
  onAddItems: (category: Category) => void;
  onFinish: () => void;
}

export default function WizardStepCategories({
  menu,
  tenantId,
  categories,
  onCategoryCreated,
  onAddItems,
  onFinish,
}: WizardStepCategoriesProps) {
  const t = useTranslations('menus');
  const tc = useTranslations('common');
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [preparationZone, setPreparationZone] = useState<PreparationZone>('kitchen');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Un nom vide ou fait d'espaces abandonnait sans un mot (audit 2026-11-10, C-060).
    if (!name.trim()) {
      toast({ title: tc('nameRequired'), variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        preparation_zone: preparationZone,
        tenant_id: tenantId,
        menu_id: menu.id,
        display_order: categories.length,
      };
      const result = await actionCreateCategory(tenantId, payload, { returning: true });
      if (result.error) {
        toast({ title: result.error, variant: 'destructive' });
        return;
      }
      toast({ title: t('categoryCreated') });
      onCategoryCreated(result.data as Category);
      setName('');
      setPreparationZone('kitchen');
      revalidateMenuCache();
    } catch {
      toast({ title: t('saveError'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pt-2">
      {/* Context badge */}
      <div className="flex items-center gap-2 text-xs text-app-text-secondary">
        <span className="px-2 py-0.5 rounded bg-accent/10 text-accent font-medium">
          {menu.name}
        </span>
      </div>

      {/* List of added categories */}
      {categories.length > 0 && (
        <div className="border border-app-border rounded-lg divide-y divide-app-border">
          {categories.map((cat) => (
            <div key={cat.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-app-text">{cat.name}</p>
              </div>
              {cat.preparation_zone && cat.preparation_zone !== 'kitchen' && (
                <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium normal-case border border-app-border text-app-text-muted">
                  {cat.preparation_zone === 'bar' ? (
                    <HugeiconsIcon size={12} icon={DrinkIcon} strokeWidth={1.5} />
                  ) : (
                    <HugeiconsIcon size={12} icon={ShuffleIcon} strokeWidth={1.5} />
                  )}
                  {cat.preparation_zone}
                </span>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onAddItems(cat)}
                className="h-8 gap-1.5 text-xs text-accent hover:text-accent hover:bg-accent/10"
              >
                <HugeiconsIcon size={14} icon={Restaurant01Icon} strokeWidth={1.5} />
                {t('wizardAddItemsButton')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Quick-add form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="wizard-cat-name" className="text-app-text">
            {t('categoryNameFr')}
          </Label>
          <Input
            id="wizard-cat-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('wizardCategoryPlaceholder')}
            maxLength={CATEGORY_NAME_MAX}
            required
            autoFocus
          />
        </div>

        {/* Preparation zone */}
        <div className="space-y-1.5">
          <Label className="text-app-text">{t('wizardPreparationZone')}</Label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: 'kitchen', icon: ChefHatIcon, labelKey: 'wizardZoneKitchen' as const },
                { value: 'bar', icon: DrinkIcon, labelKey: 'wizardZoneBar' as const },
                { value: 'both', icon: ShuffleIcon, labelKey: 'wizardZoneBoth' as const },
              ] as const
            ).map(({ value, icon: Icon, labelKey }) => (
              <Button
                key={value}
                type="button"
                variant="outline"
                onClick={() => setPreparationZone(value)}
                className={cn(
                  'flex flex-col items-center gap-1 p-2.5 rounded-lg text-xs font-medium h-auto',
                  preparationZone === value
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-app-border text-app-text-muted hover:border-app-text-secondary hover:text-app-text-secondary',
                )}
              >
                <HugeiconsIcon icon={Icon} size={16} strokeWidth={1.5} />
                {t(labelKey)}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex justify-between gap-3 pt-4 border-t border-app-border">
          <Button type="button" variant="ghost" onClick={onFinish}>
            {t('wizardFinish')}
          </Button>
          <Button type="submit" disabled={saving} variant="default" className="gap-1.5">
            {saving ? (
              <HugeiconsIcon
                size={16}
                icon={Loading03Icon}
                strokeWidth={1.5}
                className="animate-spin"
              />
            ) : (
              <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
            )}
            {t('wizardAddCategory')}
          </Button>
        </div>
      </form>
    </div>
  );
}

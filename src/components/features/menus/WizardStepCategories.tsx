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
import { Badge } from '@/components/ui/badge';
import { DialogFooter } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Row } from '@/components/shared/FieldRow';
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
      <Badge variant="secondary">{menu.name}</Badge>

      {/* List of added categories */}
      {categories.length > 0 && (
        <ItemGroup className="gap-2">
          {categories.map((cat) => (
            <Item key={cat.id} role="listitem" variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{cat.name}</ItemTitle>
              </ItemContent>
              <ItemActions>
                {cat.preparation_zone && cat.preparation_zone !== 'kitchen' && (
                  <Badge variant="outline" className="gap-1">
                    <HugeiconsIcon
                      size={12}
                      icon={cat.preparation_zone === 'bar' ? DrinkIcon : ShuffleIcon}
                      strokeWidth={1.5}
                    />
                    {cat.preparation_zone}
                  </Badge>
                )}
                <Button variant="ghost" size="sm" onClick={() => onAddItems(cat)}>
                  <HugeiconsIcon size={16} icon={Restaurant01Icon} strokeWidth={1.5} />
                  {t('wizardAddItemsButton')}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}

      {/* Quick-add form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <FieldGroup>
          <Row label={t('categoryNameFr')} htmlFor="wizard-cat-name">
            <Input
              id="wizard-cat-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('wizardCategoryPlaceholder')}
              maxLength={CATEGORY_NAME_MAX}
              required
              autoFocus
            />
          </Row>

          {/* Preparation zone */}
          <Field>
            <FieldLabel>{t('wizardPreparationZone')}</FieldLabel>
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
                  variant={preparationZone === value ? 'default' : 'outline'}
                  aria-pressed={preparationZone === value}
                  onClick={() => setPreparationZone(value)}
                >
                  <HugeiconsIcon icon={Icon} size={16} strokeWidth={1.5} />
                  {t(labelKey)}
                </Button>
              ))}
            </div>
          </Field>
        </FieldGroup>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={onFinish}>
            {t('wizardFinish')}
          </Button>
          <Button type="submit" disabled={saving} variant="default">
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
        </DialogFooter>
      </form>
    </div>
  );
}

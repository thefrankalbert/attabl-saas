'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft02Icon, Loading03Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Row } from '@/components/shared/FieldRow';
import { formatCurrency } from '@/lib/utils/currency';
import { revalidateMenuCache } from '@/lib/revalidate';
import type { Menu, Category, CurrencyCode, WizardItem } from '@/types/admin.types';
import { actionCreateMenuItem } from '@/app/actions/menu-items';

interface WizardStepItemsProps {
  menu: Menu;
  category: Category;
  tenantId: string;
  currency: CurrencyCode;
  items: WizardItem[];
  onItemCreated: (item: WizardItem) => void;
  onBack: () => void;
  onFinish: () => void;
}

export default function WizardStepItems({
  menu,
  category,
  tenantId,
  currency,
  items,
  onItemCreated,
  onBack,
  onFinish,
}: WizardStepItemsProps) {
  const t = useTranslations('menus');
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [price, setPrice] = useState<number | string>('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const numericPrice = Number(price) || 0;
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        price: numericPrice,
        description: description.trim() || null,
        category_id: category.id,
        is_available: true,
        is_featured: false,
        display_order: items.length,
      };
      const result = await actionCreateMenuItem(tenantId, payload);
      if (result.error) {
        toast({ title: result.error, variant: 'destructive' });
        return;
      }
      const itemName = name.trim();
      toast({ title: t('wizardItemAdded', { name: itemName }) });
      onItemCreated({ id: result.itemId ?? '', name: itemName, price: numericPrice });
      setName('');
      setPrice('');
      setDescription('');
      revalidateMenuCache();
    } catch {
      toast({ title: t('saveError'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pt-2">
      {/* Breadcrumb context */}
      <div className="flex items-center gap-1.5">
        <Badge variant="secondary">{menu.name}</Badge>
        <span className="text-muted-foreground">/</span>
        <Badge variant="outline">{category.name}</Badge>
      </div>

      {/* List of added items */}
      {items.length > 0 && (
        <ItemGroup className="gap-2">
          {items.map((item) => (
            <Item key={item.id} role="listitem" variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{item.name}</ItemTitle>
              </ItemContent>
              <ItemActions>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {formatCurrency(item.price, currency)}
                </span>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}

      {/* Quick-add form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <FieldGroup>
          <Row label={t('wizardItemName')} htmlFor="wizard-item-name">
            <Input
              id="wizard-item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('wizardItemNamePlaceholder')}
              required
              autoFocus
            />
          </Row>
          <Row label={t('wizardItemPrice', { currency })} htmlFor="wizard-item-price">
            <Input
              id="wizard-item-price"
              type="number"
              min={0}
              step="any"
              value={price}
              onChange={(e) => setPrice(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder="0"
              className="w-32"
            />
          </Row>
          <Row label={t('wizardItemDescription')} htmlFor="wizard-item-desc">
            <Input
              id="wizard-item-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('wizardItemDescPlaceholder')}
            />
          </Row>
        </FieldGroup>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={onBack} className="sm:mr-auto">
            <HugeiconsIcon size={16} icon={ArrowLeft02Icon} strokeWidth={1.5} />
            {t('wizardBackToCategories')}
          </Button>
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
            {t('wizardAddItem')}
          </Button>
        </DialogFooter>
      </form>
    </div>
  );
}

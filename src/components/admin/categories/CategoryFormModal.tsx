'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { ChefHatIcon, DrinkIcon, Loading03Icon, ShuffleIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import ImageUpload from '@/components/shared/ImageUpload';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminModal from '@/components/admin/AdminModal';
import { CategoryIconPicker } from '@/components/admin/CategoryIconPicker';
import { suggestIconForName, getFoodIcon } from '@/lib/config/food-icons';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import type { Menu, PreparationZone } from '@/types/admin.types';
import type { CategoryWithCount } from './types';
import { CATEGORY_NAME_MAX } from '@/lib/validations/category.schema';

const FEATURED_LIMIT = 8;

interface CategoryFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingCategory: CategoryWithCount | null;
  categories: CategoryWithCount[];
  menus: Pick<Menu, 'id' | 'name'>[];
  saving: boolean;
  name: string;
  setName: (value: string) => void;
  nameEn: string;
  setNameEn: (value: string) => void;
  displayOrder: number | string;
  setDisplayOrder: (value: number | string) => void;
  preparationZone: PreparationZone;
  setPreparationZone: (value: PreparationZone) => void;
  isFeaturedOnHome: boolean;
  setIsFeaturedOnHome: (value: boolean) => void;
  menuId: string;
  setMenuId: (value: string) => void;
  isActive: boolean;
  setIsActive: (value: boolean) => void;
  iconName: string | null;
  setIconName: (value: string | null) => void;
  imageUrl: string | null;
  setImageUrl: (value: string | null) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CategoryFormModal({
  isOpen,
  onClose,
  editingCategory,
  categories,
  menus,
  saving,
  name,
  setName,
  nameEn,
  setNameEn,
  displayOrder,
  setDisplayOrder,
  preparationZone,
  setPreparationZone,
  isFeaturedOnHome,
  setIsFeaturedOnHome,
  menuId,
  setMenuId,
  isActive,
  setIsActive,
  iconName,
  setIconName,
  imageUrl,
  setImageUrl,
  onSubmit,
}: CategoryFormModalProps) {
  const t = useTranslations('categories');
  const tc = useTranslations('common');
  const seg = useSegmentTerms();

  const featuredCount = categories.filter((c) => c.is_featured_on_home === true).length;

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={editingCategory ? t('editCategoryTitle') : t('newCategoryTitle')}
    >
      <form onSubmit={onSubmit} className="space-y-6">
        <FieldGroup>
          <Row label={t('nameFr')} htmlFor="cat-name">
            <Input
              id="cat-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!iconName) {
                  const suggested = suggestIconForName(e.target.value);
                  if (suggested) setIconName(suggested);
                }
              }}
              placeholder={t('nameFrPlaceholder')}
              maxLength={CATEGORY_NAME_MAX}
              required
            />
          </Row>
          <Row label={t('nameEn')} htmlFor="cat-name-en">
            <Input
              id="cat-name-en"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder={t('nameEnPlaceholder')}
              maxLength={CATEGORY_NAME_MAX}
            />
          </Row>
          <Row label={t('displayOrder')} htmlFor="cat-order">
            <Input
              id="cat-order"
              type="number"
              value={displayOrder}
              onChange={(e) => setDisplayOrder(e.target.value === '' ? '' : Number(e.target.value))}
              min={0}
              className="w-28"
            />
          </Row>
          {/* Menu selector */}
          {menus.length > 0 && (
            <Row label={t('menu')} htmlFor="cat-menu">
              <Select value={menuId} onValueChange={setMenuId}>
                <SelectTrigger id="cat-menu" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {menus.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
          )}
          {/* Featured on home toggle */}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="cat-featured">{t('featuredOnHome')}</FieldLabel>
              <FieldDescription>{t('featuredOnHomeDesc')}</FieldDescription>
              {isFeaturedOnHome &&
                featuredCount >= FEATURED_LIMIT &&
                !(editingCategory && editingCategory.is_featured_on_home === true) && (
                  <FieldDescription className="text-status-warning">
                    {t('featuredOnHomeLimit', { count: FEATURED_LIMIT })}
                  </FieldDescription>
                )}
            </FieldContent>
            <Switch
              id="cat-featured"
              checked={isFeaturedOnHome}
              onCheckedChange={setIsFeaturedOnHome}
            />
          </Field>
          {/* Active toggle */}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="cat-active">{t('isActive')}</FieldLabel>
              <FieldDescription>{t('isActiveDesc')}</FieldDescription>
            </FieldContent>
            <Switch id="cat-active" checked={isActive} onCheckedChange={setIsActive} />
          </Field>
          {/* Icon picker */}
          <Field>
            <FieldLabel>
              {iconName && (
                <HugeiconsIcon
                  icon={getFoodIcon(iconName)}
                  size={16}
                  strokeWidth={1.5}
                  className="shrink-0"
                />
              )}
              {t('icon')}
            </FieldLabel>
            <CategoryIconPicker
              value={iconName}
              usedIcons={categories
                .filter((c) => !editingCategory || c.id !== editingCategory.id)
                .map((c) => c.icon)
                .filter((i): i is string => !!i)}
              onChange={setIconName}
            />
          </Field>
          {/* Cover image (shown behind the icon on the storefront home tile) */}
          <Field>
            <FieldContent>
              <FieldLabel>{t('coverImage')}</FieldLabel>
              <FieldDescription>{t('coverImageDesc')}</FieldDescription>
            </FieldContent>
            <div className="max-w-sm">
              <ImageUpload
                value={imageUrl || ''}
                onChange={(url) => setImageUrl(url)}
                onRemove={() => setImageUrl(null)}
                disabled={saving}
                bucket="menu-items"
                aspect={1}
                maxWidth={800}
              />
            </div>
          </Field>
          {/* Preparation zone selector */}
          <Field>
            <FieldContent>
              <FieldLabel>{t('preparationZone')}</FieldLabel>
              <FieldDescription>{t('preparationZoneDesc')}</FieldDescription>
            </FieldContent>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  { value: 'kitchen', icon: ChefHatIcon, label: seg.productionZone },
                  { value: 'bar', icon: DrinkIcon, label: t('zoneBar') },
                  { value: 'both', icon: ShuffleIcon, label: t('zoneBoth') },
                ] as const
              ).map(({ value, icon: Icon, label }) => (
                <Button
                  key={value}
                  type="button"
                  variant={preparationZone === value ? 'default' : 'outline'}
                  aria-pressed={preparationZone === value}
                  onClick={() => setPreparationZone(value)}
                >
                  <HugeiconsIcon icon={Icon} size={16} strokeWidth={1.5} />
                  {label}
                </Button>
              ))}
            </div>
          </Field>
        </FieldGroup>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button type="submit" disabled={saving} variant="default">
            {saving && (
              <HugeiconsIcon
                size={16}
                icon={Loading03Icon}
                strokeWidth={1.5}
                className="animate-spin"
              />
            )}
            {editingCategory ? t('update') : t('create')}
          </Button>
        </DialogFooter>
      </form>
    </AdminModal>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Image01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { usePermissions } from '@/hooks/usePermissions';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import type { Category } from '@/types/admin.types';
import { MENU_WITH_PRICE } from '@/lib/admin-roles';

interface ItemsHeaderProps {
  categories: Category[];
  categoryFilterValue: string;
  availableFilterValue: string;
  onCategoryChange: (value: string) => void;
  onAvailableChange: (value: string) => void;
  onAddItem: () => void;
  onBatchPhotos: () => void;
}

export function ItemsHeader({
  categories,
  categoryFilterValue,
  availableFilterValue,
  onCategoryChange,
  onAvailableChange,
  onAddItem,
  onBatchPhotos,
}: ItemsHeaderProps) {
  const t = useTranslations('items');
  const seg = useSegmentTerms();
  // Creer un plat fixe aussi son prix: sans `menu.edit` ET `menu.price`, pas de
  // bouton d'ajout (le serveur refuserait l'enregistrement).
  const permissions = usePermissions();
  const canEdit = permissions.can(MENU_WITH_PRICE);
  // Une photo ne touche pas au prix : `menu.edit` suffit (comme la fiche article).
  const canEditPhotos = permissions.can('menu.edit');

  return (
    <AdminPageHeader
      title={t('title')}
      actions={
        <>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Select value={categoryFilterValue} onValueChange={onCategoryChange}>
              <SelectTrigger
                aria-label={t('filterCategoryLabel')}
                className="h-9 w-full sm:w-auto sm:min-w-44 sm:max-w-64 text-xs rounded-lg border border-app-border text-app-text focus:ring-accent/30"
              >
                <SelectValue placeholder={t('allCategories')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('allCategories')}</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={availableFilterValue} onValueChange={onAvailableChange}>
              <SelectTrigger
                aria-label={t('filterAvailabilityLabel')}
                className="h-9 w-full sm:w-36 text-xs rounded-lg border border-app-border text-app-text focus:ring-accent/30"
              >
                <SelectValue placeholder={t('all')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('all')}</SelectItem>
                <SelectItem value="available">{t('inStock')}</SelectItem>
                <SelectItem value="unavailable">{t('outOfStock')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {canEditPhotos && (
            <Button onClick={onBatchPhotos} variant="outline" className="ml-auto h-9 shrink-0">
              <HugeiconsIcon size={16} icon={Image01Icon} strokeWidth={1.5} />
              {t('batchPhotos.button')}
            </Button>
          )}
          {canEdit && (
            <Button onClick={onAddItem} variant="default" className="h-9 shrink-0">
              <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
              {seg.addItem}
            </Button>
          )}
        </>
      }
    />
  );
}

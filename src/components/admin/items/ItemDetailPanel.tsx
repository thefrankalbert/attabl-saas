'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  Cancel01Icon,
  Image01Icon,
  StarIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import Image from 'next/image';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { formatCurrency } from '@/lib/utils/currency';
import { usePermissions } from '@/hooks/usePermissions';
import type { CurrencyCode, MenuItem } from '@/types/admin.types';

interface ItemDetailPanelProps {
  item: MenuItem;
  currency: CurrencyCode;
  onClose: () => void;
  onEdit: (item: MenuItem) => void;
}

export function ItemDetailPanel({ item, currency, onClose, onEdit }: ItemDetailPanelProps) {
  const t = useTranslations('items');
  const canEdit = usePermissions().can('menu.edit');
  const ta = useTranslations('allergens');

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto bg-app-card p-0 sm:w-96 sm:max-w-sm"
      >
        {/* Panel Header (la croix de fermeture, le focus et Echap viennent du Sheet) */}
        <div className="border-b border-app-border p-5 pr-12">
          <SheetTitle className="text-base font-bold text-app-text">{t('details')}</SheetTitle>
          <SheetDescription className="sr-only">{item.name}</SheetDescription>
        </div>

        {/* Panel Content */}
        <div className="p-5 space-y-5">
          {/* Image */}
          {item.image_url ? (
            <div className="relative w-full h-48">
              <Image
                src={item.image_url}
                alt={item.name}
                fill
                sizes="(max-width: 640px) 100vw, 400px"
                className="rounded-xl object-cover border border-app-border"
              />
            </div>
          ) : (
            <div className="w-full h-48 rounded-xl bg-app-bg border border-app-border flex items-center justify-center">
              <HugeiconsIcon
                size={48}
                icon={Image01Icon}
                strokeWidth={1.5}
                className="text-app-text-muted"
              />
            </div>
          )}

          {/* Name */}
          <div className="space-y-1">
            <p className="text-xs text-app-text-muted font-medium">{t('nameFr')}</p>
            <p className="text-sm font-semibold text-app-text">{item.name}</p>
          </div>

          {/* Name EN */}
          <div className="space-y-1">
            <p className="text-xs text-app-text-muted font-medium">{t('nameEn')}</p>
            <p className="text-sm text-app-text">{item.name_en || '-'}</p>
          </div>

          {/* Description */}
          <div className="space-y-1">
            <p className="text-xs text-app-text-muted font-medium">{t('descriptionFr')}</p>
            <p className="text-sm text-app-text">{item.description || t('noDescription')}</p>
          </div>

          {/* Price */}
          <div className="space-y-1">
            <p className="text-xs text-app-text-muted font-medium">{t('price')}</p>
            <p className="text-lg font-bold text-app-text tabular-nums">
              {formatCurrency(item.price, currency)}
            </p>
            {item.prices && Object.keys(item.prices).length > 0 && (
              <div className="flex flex-wrap gap-2 mt-1">
                {Object.entries(item.prices as Record<string, number>).map(([cur, val]) => (
                  <span
                    key={cur}
                    className="text-xs text-app-text-secondary bg-app-elevated px-2 py-0.5 rounded"
                  >
                    {formatCurrency(val, cur as CurrencyCode)}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Category */}
          <div className="space-y-1">
            <p className="text-xs text-app-text-muted font-medium">{t('category')}</p>
            <p className="text-sm text-app-text">{item.category?.name || t('uncategorized')}</p>
          </div>

          {/* Allergens */}
          {item.allergens && item.allergens.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-app-text-muted font-medium flex items-center gap-1">
                <HugeiconsIcon size={12} icon={Alert02Icon} strokeWidth={1.5} />
                {ta('title')}
              </p>
              <div className="flex flex-wrap gap-1">
                {item.allergens.map((a) => (
                  <Badge key={a} variant="warning">
                    {ta(a)}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Calories */}
          {item.calories != null && (
            <div className="space-y-1">
              <p className="text-xs text-app-text-muted font-medium">{ta('calories')}</p>
              <p className="text-sm text-app-text">{item.calories} kcal</p>
            </div>
          )}

          {/* Availability & Featured badges */}
          <div className="flex items-center gap-2">
            <Badge variant={item.is_available ? 'success' : 'muted'} className="gap-1">
              <HugeiconsIcon
                size={12}
                icon={item.is_available ? Tick02Icon : Cancel01Icon}
                strokeWidth={1.5}
              />
              {item.is_available ? t('stock') : t('exhausted')}
            </Badge>
            {item.is_featured && (
              <Badge variant="warning" className="gap-1">
                <HugeiconsIcon
                  size={12}
                  icon={StarIcon}
                  strokeWidth={1.5}
                  className="fill-current"
                />
                {t('featured')}
              </Badge>
            )}
          </div>

          {/* Edit Button (menu.edit only: sinon refus serveur a l'enregistrement) */}
          {canEdit && (
            <Button
              variant="default"
              className="w-full mt-2"
              onClick={() => {
                onEdit(item);
                onClose();
              }}
            >
              {t('edit')}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

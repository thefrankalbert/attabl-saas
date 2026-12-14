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
import { Empty, EmptyMedia } from '@/components/ui/empty';
import { Field, FieldGroup, FieldTitle } from '@/components/ui/field';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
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
      <SheetContent side="right" className="w-full overflow-y-auto sm:w-96 sm:max-w-sm">
        {/* La croix de fermeture, le focus et Echap viennent du Sheet */}
        <SheetHeader>
          <SheetTitle>{t('details')}</SheetTitle>
          <SheetDescription>{item.name}</SheetDescription>
        </SheetHeader>

        <FieldGroup className="gap-5">
          {/* Image */}
          {item.image_url ? (
            <div className="relative h-48 w-full shrink-0">
              <Image
                src={item.image_url}
                alt={item.name}
                fill
                sizes="(max-width: 640px) 100vw, 400px"
                className="rounded-md object-cover"
              />
            </div>
          ) : (
            <Empty className="h-48 flex-none bg-muted p-0 md:p-0">
              <EmptyMedia>
                <HugeiconsIcon size={48} icon={Image01Icon} strokeWidth={1.5} />
              </EmptyMedia>
            </Empty>
          )}

          {/* Name */}
          <Field className="gap-1">
            <FieldTitle className="text-muted-foreground">{t('nameFr')}</FieldTitle>
            <p className="text-sm font-medium">{item.name}</p>
          </Field>

          {/* Name EN */}
          <Field className="gap-1">
            <FieldTitle className="text-muted-foreground">{t('nameEn')}</FieldTitle>
            <p className="text-sm">{item.name_en || '-'}</p>
          </Field>

          {/* Description */}
          <Field className="gap-1">
            <FieldTitle className="text-muted-foreground">{t('descriptionFr')}</FieldTitle>
            <p className="text-sm">{item.description || t('noDescription')}</p>
          </Field>

          {/* Price */}
          <Field className="gap-1">
            <FieldTitle className="text-muted-foreground">{t('price')}</FieldTitle>
            <p className="text-lg font-semibold tabular-nums">
              {formatCurrency(item.price, currency)}
            </p>
            {item.prices && Object.keys(item.prices).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(item.prices as Record<string, number>).map(([cur, val]) => (
                  <Badge key={cur} variant="secondary">
                    {formatCurrency(val, cur as CurrencyCode)}
                  </Badge>
                ))}
              </div>
            )}
          </Field>

          {/* Category */}
          <Field className="gap-1">
            <FieldTitle className="text-muted-foreground">{t('category')}</FieldTitle>
            <p className="text-sm">{item.category?.name || t('uncategorized')}</p>
          </Field>

          {/* Allergens */}
          {item.allergens && item.allergens.length > 0 && (
            <Field className="gap-1">
              <FieldTitle className="text-muted-foreground">
                <HugeiconsIcon size={16} icon={Alert02Icon} strokeWidth={1.5} />
                {ta('title')}
              </FieldTitle>
              <div className="flex flex-wrap gap-1">
                {item.allergens.map((a) => (
                  <Badge key={a} variant="warning">
                    {ta(a)}
                  </Badge>
                ))}
              </div>
            </Field>
          )}

          {/* Calories */}
          {item.calories != null && (
            <Field className="gap-1">
              <FieldTitle className="text-muted-foreground">{ta('calories')}</FieldTitle>
              <p className="text-sm">{item.calories} kcal</p>
            </Field>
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
        </FieldGroup>

        {/* Edit Button (menu.edit only: sinon refus serveur a l'enregistrement) */}
        {canEdit && (
          <SheetFooter>
            <Button
              variant="default"
              className="w-full"
              onClick={() => {
                onEdit(item);
                onClose();
              }}
            >
              {t('edit')}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

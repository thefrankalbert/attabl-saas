'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { PackageAddIcon, PackageOpenIcon, Search01Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Button } from '@/components/ui/button';

// Shown when the tenant has no stock movements at all: onboarding empty state
// that explains what movements are and points to where the first one is created.
export function StockHistoryEmpty({ inventoryHref }: { inventoryHref: string }) {
  const t = useTranslations('stockHistory');
  return (
    <AdminEmptyState
      icon={PackageOpenIcon}
      title={t('emptyTitle')}
      description={t('emptyDescription')}
      action={
        <Button asChild size="sm">
          <Link href={inventoryHref}>
            <HugeiconsIcon icon={PackageAddIcon} size={16} strokeWidth={1.5} />
            {t('emptyCta')}
          </Link>
        </Button>
      }
    />
  );
}

// Shown when movements exist but the active filter or search matches none.
export function StockHistoryNoResults({ onClear }: { onClear: () => void }) {
  const t = useTranslations('stockHistory');
  return (
    <AdminEmptyState
      icon={Search01Icon}
      title={t('noResultsTitle')}
      description={t('noResultsHint')}
      action={
        <Button variant="outline" size="sm" onClick={onClear}>
          {t('clearFilters')}
        </Button>
      }
    />
  );
}

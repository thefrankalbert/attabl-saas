'use client';

import { useTranslations } from 'next-intl';
import { Medal01Icon } from '@hugeicons/core-free-icons';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { cn } from '@/lib/utils';
import type { CurrencyFormatter, TopItem } from './reports.types';

interface TopProductsCardProps {
  topItems: TopItem[];
  fmt: CurrencyFormatter;
}

export function TopProductsCard({ topItems, fmt }: TopProductsCardProps) {
  const t = useTranslations('reports');

  return (
    <SectionCard icon={Medal01Icon} title={t('top5Products')}>
      <div className="space-y-3">
        {topItems.map((item, index) => (
          <div key={item.id} className="flex items-center justify-between group">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span
                className={cn(
                  'flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-[10px] font-bold',
                  index === 0 ? 'bg-accent/15 text-accent' : 'bg-app-elevated text-app-text-muted',
                )}
              >
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-app-text break-words">{item.name}</p>
                <p className="text-[10px] text-app-text-muted">
                  {t('salesCount', { count: item.quantity })}
                </p>
              </div>
            </div>
            {item.revenue !== null && (
              <span className="text-xs font-bold text-app-text tabular-nums shrink-0 ml-2">
                {fmt(item.revenue)}
              </span>
            )}
          </div>
        ))}
        {topItems.length === 0 && (
          <AdminEmptyState icon={Medal01Icon} title={t('noData')} compact />
        )}
      </div>
    </SectionCard>
  );
}

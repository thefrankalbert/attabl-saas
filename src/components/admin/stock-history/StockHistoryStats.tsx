import { useTranslations } from 'next-intl';
import { ArrowDownRight01Icon, ArrowUpRight01Icon, BoxIcon } from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import { cn } from '@/lib/utils';

interface StockHistoryStatsProps {
  stats: { additions: number; removals: number; uniqueIngredients: number };
}

function StatCard({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon: IconSvgElement;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row items-center gap-3 space-y-0 p-4">
        <IconTile icon={icon} size="sm" />
        <div className="min-w-0 flex-1">
          <CardDescription>{label}</CardDescription>
          <CardTitle
            className={cn(
              'mt-0.5 text-xl font-semibold leading-tight tracking-tight tabular-nums',
              valueClassName,
            )}
          >
            {value}
          </CardTitle>
        </div>
      </CardHeader>
    </Card>
  );
}

export default function StockHistoryStats({ stats }: StockHistoryStatsProps) {
  const t = useTranslations('stockHistory');
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <StatCard
        icon={ArrowUpRight01Icon}
        label={t('statsAdditions')}
        value={`+${stats.additions}`}
        valueClassName={stats.additions > 0 ? 'text-status-success' : 'text-app-text-muted'}
      />
      <StatCard
        icon={ArrowDownRight01Icon}
        label={t('statsRemovals')}
        value={`-${stats.removals}`}
        valueClassName={stats.removals > 0 ? 'text-status-error' : 'text-app-text-muted'}
      />
      <StatCard icon={BoxIcon} label={t('statsProducts')} value={String(stats.uniqueIngredients)} />
    </div>
  );
}

import { useTranslations } from 'next-intl';
import { ArrowDownRight01Icon, ArrowUpRight01Icon, BoxIcon } from '@hugeicons/core-free-icons';
import { ReportKpiCard } from '@/components/admin/reports/ReportKpiCard';

interface StockHistoryStatsProps {
  stats: { additions: number; removals: number; uniqueIngredients: number };
}

/** Trois chiffres sur une seule rangee a toutes les largeurs (la liste garde sa hauteur sur telephone). */
export default function StockHistoryStats({ stats }: StockHistoryStatsProps) {
  const t = useTranslations('stockHistory');
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      <ReportKpiCard
        compact
        icon={ArrowUpRight01Icon}
        label={t('statsAdditions')}
        value={stats.additions > 0 ? `+${stats.additions}` : '0'}
        valueClassName={stats.additions > 0 ? 'text-status-success' : 'text-app-text-muted'}
      />
      <ReportKpiCard
        compact
        icon={ArrowDownRight01Icon}
        label={t('statsRemovals')}
        value={stats.removals > 0 ? `-${stats.removals}` : '0'}
        valueClassName={stats.removals > 0 ? 'text-status-error' : 'text-app-text-muted'}
      />
      <ReportKpiCard
        compact
        icon={BoxIcon}
        label={t('statsProducts')}
        value={String(stats.uniqueIngredients)}
      />
    </div>
  );
}

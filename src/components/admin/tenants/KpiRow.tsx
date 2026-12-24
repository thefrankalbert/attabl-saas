'use client';

import { useLocale, useTranslations } from 'next-intl';
import { SectionCards, type SectionCardData } from '@/components/admin/dashboard/SectionCards';
import { deltaPercent } from '@/app/admin/tenants/command-center.derive';
import type { CommandCenterTotals } from '@/types/command-center.types';
import { formatAmount, getCurrencySymbol } from '@/lib/utils/currency';
import { cn } from '@/lib/utils';

interface KpiRowProps {
  /** `null`: chiffres indisponibles. */
  totals: CommandCenterTotals | null;
  /** `null`: devises differentes, pas de total d'argent. */
  currency: string | null;
  online: number;
  total: number;
}

export function KpiRow({ totals, currency, online, total }: KpiRowProps) {
  const t = useTranslations('admin.tenants.commandCenter.kpi');
  const locale = useLocale();

  function card(
    desc: string,
    current: number | null | undefined,
    previous: number | null | undefined,
    format: (v: number) => string,
    unit: string,
    emptyLine: string,
  ): SectionCardData {
    if (!totals) return { desc, value: '-', line1: t('unavailable'), line2: t('compare') };
    if (current === null || current === undefined) {
      return { desc, value: '-', line1: emptyLine, line2: t('compare') };
    }
    const delta = deltaPercent(current, previous ?? 0);
    const up = current >= (previous ?? 0);
    // Sans base de comparaison: un remboursement seul n'est pas une nouveaute.
    let line1 = current === 0 ? t('noSales') : current > 0 ? t('new') : t('down');
    if (delta !== null) line1 = delta === 0 ? t('flat') : delta > 0 ? t('up') : t('down');
    return {
      desc,
      value: format(current),
      unit,
      deltaText: delta === null ? undefined : `${delta > 0 ? '+' : ''}${delta} %`,
      up,
      line1,
      line2: t('compare'),
    };
  }

  const amount = (v: number) => formatAmount(v, currency);
  const unit = currency ? ` ${getCurrencySymbol(currency)}` : '';
  const cards: SectionCardData[] = [
    card(
      t('revenue'),
      currency ? totals?.revenue : null,
      totals?.revenue_yesterday,
      amount,
      unit,
      t('mixed'),
    ),
    card(
      t('orders'),
      totals?.orders,
      totals?.orders_yesterday,
      (v) => new Intl.NumberFormat(locale).format(v),
      '',
      t('noSales'),
    ),
    card(
      t('basket'),
      totals?.basket,
      totals?.basket_yesterday,
      amount,
      unit,
      currency ? t('noPaidSale') : t('mixed'),
    ),
  ];
  if (total > 1) {
    cards.push({
      desc: t('online'),
      value: String(online),
      unit: ` / ${total}`,
      line1: t('onlineLine'),
      line2: t('onlineSub'),
    });
  }

  return (
    <div
      className={cn(
        'md:max-xl:[&_[data-testid=dashboard-kpis]>*>*]:p-3 [&_[data-testid=dashboard-kpis]_.gap-1]:whitespace-nowrap [@media(max-height:899px)]:[&_[data-testid=dashboard-kpis]>*>:last-child]:hidden',
        cards.length === 4
          ? 'md:[&_[data-testid=dashboard-kpis]]:grid-cols-4'
          : 'md:[&_[data-testid=dashboard-kpis]]:grid-cols-3',
      )}
    >
      <SectionCards cards={cards} />
    </div>
  );
}

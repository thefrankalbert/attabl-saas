'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HandPlatterIcon, Wallet01Icon } from '@hugeicons/core-free-icons';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { PeriodPills } from '@/components/admin/reports/PeriodPills';
import { ReportKpiCard } from '@/components/admin/reports/ReportKpiCard';
import { ReportLoadError } from '@/components/admin/reports/ReportLoadError';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { useMySales } from '@/hooks/queries/useMySales';
import { useSessionState } from '@/hooks/useSessionState';
import { ALL_PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payments/methods';
import { formatCurrencyMinor } from '@/lib/utils/money';
import type { CurrencyCode } from '@/types/admin.types';
import type { Period } from '@/components/admin/reports/reports.types';
import { Skeleton } from '@/components/ui/skeleton';

interface MySalesClientProps {
  tenantId: string;
  currency?: CurrencyCode;
  /** Fuseau du restaurant (resolveTenantTimezone) : bornes des periodes. */
  timezone: string;
}

const isKnown = (m: string): m is PaymentMethodId =>
  (ALL_PAYMENT_METHOD_IDS as string[]).includes(m);

/** "Mes ventes" : ce que le membre a servi et ce qu'il a encaisse lui-meme. */
export default function MySalesClient({
  tenantId,
  currency = 'XAF',
  timezone,
}: MySalesClientProps) {
  const t = useTranslations('mySales');
  const tm = useTranslations('admin.settings.paymentMethod');
  const fmt = useCallback((amount: number) => formatCurrencyMinor(amount, currency), [currency]);
  const [period, setPeriod] = useSessionState<Period>('my-sales:period', 'today');
  // Meme garde d'hydratation que ReportsClient (periode lue dans sessionStorage).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const { data, isLoading, error, refetch } = useMySales(tenantId, period, timezone);

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 space-y-4">
        <AdminPageHeader
          title={t('title')}
          actions={<PeriodPills period={period} setPeriod={setPeriod} />}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
        {error ? (
          <ReportLoadError
            title={t('loadError')}
            retryLabel={t('retry')}
            onRetry={() => refetch()}
          />
        ) : isLoading || !mounted || !data ? (
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <ReportKpiCard
                icon={HandPlatterIcon}
                label={t('servedLabel')}
                value={fmt(data.orders.amount)}
                note={t('ordersCount', { count: data.orders.count })}
              />
              <ReportKpiCard
                icon={Wallet01Icon}
                label={t('collectedLabel')}
                value={fmt(data.collectedTotal)}
                note={t('collectedHint')}
              />
            </div>

            <SectionCard icon={Wallet01Icon} title={t('byMethodTitle')}>
              {data.collected.length === 0 ? (
                <AdminEmptyState icon={Wallet01Icon} title={t('nothingCollected')} compact />
              ) : (
                <ul className="divide-y divide-app-border/40">
                  {data.collected.map((row) => (
                    <li
                      key={row.method}
                      className="flex items-baseline justify-between gap-3 py-2 text-sm"
                    >
                      <span className="min-w-0 truncate font-medium text-app-text">
                        {isKnown(row.method) ? tm(`${row.method}.label`) : row.method}
                        <span className="ml-2 text-xs font-normal tabular-nums text-app-text-muted">
                          {t('paymentsCount', { count: row.count })}
                        </span>
                      </span>
                      <span className="whitespace-nowrap font-semibold tabular-nums text-app-text">
                        {fmt(row.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HandPlatter, Wallet } from 'lucide-react';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { PeriodPills } from '@/components/admin/reports/PeriodPills';
import { Button } from '@/components/ui/button';
import { useMySales } from '@/hooks/queries/useMySales';
import { useSessionState } from '@/hooks/useSessionState';
import { ALL_PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payments/methods';
import { formatCurrencyMinor } from '@/lib/utils/money';
import type { CurrencyCode } from '@/types/admin.types';
import type { Period } from '@/components/admin/reports/reports.types';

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
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-sm text-status-error">{t('loadError')}</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => refetch()}>
              {t('retry')}
            </Button>
          </div>
        ) : isLoading || !mounted || !data ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-24 animate-pulse rounded-xl bg-app-elevated" />
            <div className="h-48 animate-pulse rounded-xl bg-app-elevated" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex items-center gap-3 rounded-xl border border-app-border/60 bg-app-card p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-app-elevated text-app-text-muted">
                  <HandPlatter className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-app-text-muted">
                    {t('servedLabel')}
                  </p>
                  <p className="mt-0.5 text-xl font-bold leading-tight tabular-nums text-app-text">
                    {fmt(data.orders.amount)}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-app-text-muted">
                    {t('ordersCount', { count: data.orders.count })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-app-border/60 bg-app-card p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Wallet className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-app-text-muted">
                    {t('collectedLabel')}
                  </p>
                  <p className="mt-0.5 text-xl font-bold leading-tight tabular-nums text-app-text">
                    {fmt(data.collectedTotal)}
                  </p>
                  <p className="mt-0.5 text-xs text-app-text-muted">{t('collectedHint')}</p>
                </div>
              </div>
            </div>

            <section className="space-y-3 rounded-xl border border-app-border/60 bg-app-card p-4">
              <h2 className="text-sm font-bold text-app-text">{t('byMethodTitle')}</h2>
              {data.collected.length === 0 ? (
                <p className="text-sm text-app-text-muted">{t('nothingCollected')}</p>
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
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

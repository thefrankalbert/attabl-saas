'use client';

import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCashHistory } from '@/hooks/queries/useCashRegister';
import { formatCurrencyMinor } from '@/lib/utils/money';
import { cn } from '@/lib/utils';
import type { CurrencyCode } from '@/types/admin.types';
import OffShiftCashNote from './OffShiftCashNote';

interface CashSessionHistoryProps {
  tenantId: string;
  currency: CurrencyCode;
}

/** Historique des caisses pour le gerant : qui a ouvert, compte, cloture, et l'ecart. */
export default function CashSessionHistory({ tenantId, currency }: CashSessionHistoryProps) {
  const t = useTranslations('cashRegister');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const { data, isLoading, error } = useCashHistory(tenantId, true);
  const fmt = (minor: number | null) =>
    minor === null ? '-' : formatCurrencyMinor(minor, currency);
  const when = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(locale, {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZone,
        })
      : '-';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('historyTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-status-error">{t('loadError')}</p>
        ) : isLoading || !data ? (
          <p className="text-sm text-app-text-muted">{t('loading')}</p>
        ) : data.length === 0 ? (
          <p className="text-sm text-app-text-muted">{t('historyEmpty')}</p>
        ) : (
          <ul className="divide-y divide-app-border">
            {data.map((s) => (
              <li
                key={s.id}
                className="grid grid-cols-1 gap-2 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-app-text">
                    <span>{when(s.openedAt)}</span>
                    <Badge variant="outline">{t(`status_${s.status}`)}</Badge>
                  </p>
                  <p className="text-xs text-app-text-secondary">
                    {t('historyPeople', {
                      opened: s.openedByName ?? t('deletedAccount'),
                      counted: s.countedByName ?? '-',
                      closed: s.closedByName ?? '-',
                    })}
                  </p>
                  <OffShiftCashNote
                    offShiftCash={s.offShiftCash}
                    offShiftSince={s.offShiftSince}
                    currency={currency}
                  />
                  {s.closeNote && (
                    <p className="text-xs text-app-text-secondary break-words">{s.closeNote}</p>
                  )}
                </div>
                <dl className="grid grid-cols-3 gap-3 text-right font-mono tabular-nums">
                  <div>
                    <dt className="text-[11px] font-sans text-app-text-secondary">
                      {t('expected')}
                    </dt>
                    <dd>{fmt(s.expectedAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-sans text-app-text-secondary">
                      {t('counted')}
                    </dt>
                    <dd>{fmt(s.countedAmount)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-sans text-app-text-secondary">
                      {t('variance')}
                    </dt>
                    <dd
                      className={cn(
                        s.variance !== null && s.variance < 0 && 'text-status-error',
                        s.variance !== null && s.variance > 0 && 'text-[var(--warning)]',
                      )}
                    >
                      {fmt(s.variance)}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

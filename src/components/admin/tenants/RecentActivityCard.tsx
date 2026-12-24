'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Clock, ShoppingBag } from '@/lib/icons';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { RecentOrder } from '@/types/command-center.types';
import { LIST_CLASSES, useClippedInert } from './AlertsCard';
import { mapFluxStatus } from './flux-status';
import { ORDER_STATUS_KEY, money, timeOf } from './format';

interface RecentActivityCardProps {
  orders: RecentOrder[];
  unavailable: boolean;
  /** La derniere actualisation a echoue: les lignes datent de `updatedAt`. */
  stale: boolean;
  /** Heure des chiffres affiches. */
  updatedAt: Date | null;
  multiTenant: boolean;
  mixedCurrencies: boolean;
}

export function RecentActivityCard({
  orders,
  unavailable,
  stale,
  updatedAt,
  multiTenant,
  mixedCurrencies,
}: RecentActivityCardProps) {
  const t = useTranslations('admin.tenants.commandCenter.activity');
  const locale = useLocale();
  const { ref: listRef } = useClippedInert(orders.map((o) => o.id).join());

  function lastOrder(): string | null {
    if (!updatedAt || !orders[0]) return null;
    const minutes = Math.max(
      0,
      Math.floor((updatedAt.getTime() - Date.parse(orders[0].created_at)) / 60_000),
    );
    if (minutes < 1) return t('lastJustNow');
    if (minutes < 60) return t('lastMinutes', { minutes });
    if (minutes < 24 * 60) return t('lastHours', { hours: Math.floor(minutes / 60) });
    return null;
  }

  const when = (iso: string) => {
    const date = new Date(iso);
    const sameDay = updatedAt?.toDateString() === date.toDateString();
    return sameDay
      ? timeOf(date, locale)
      : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  };
  const last = unavailable || stale ? null : lastOrder();

  return (
    <Card className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl">
      <CardHeader className="p-3">
        <CardTitle className="text-sm">
          <h2 className="flex items-center gap-2">
            <Clock className="size-4" />
            {t('title')}
          </h2>
        </CardTitle>
        {!unavailable && updatedAt && (
          <CardDescription className="text-xs">
            {t(stale ? 'stale' : 'live', { time: timeOf(updatedAt, locale) })}
            {last && <span className="block">{last}</span>}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent ref={listRef} className={LIST_CLASSES}>
        {unavailable || orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {unavailable ? t('unavailable') : t('empty')}
          </p>
        ) : (
          orders.map((o) => (
            <Item key={o.id} variant="muted" size="sm" asChild className="gap-2 p-2">
              <Link href={`/sites/${o.tenant_slug}/admin/orders/${o.id}`}>
                <ItemMedia>
                  <ShoppingBag className="size-4 text-muted-foreground" />
                </ItemMedia>
                <ItemContent className="min-w-0 gap-0">
                  <ItemTitle className="text-xs">
                    {t('order', { number: o.order_number })}
                  </ItemTitle>
                  <ItemDescription className="line-clamp-1 text-xs">
                    {t(`status.${ORDER_STATUS_KEY[mapFluxStatus(o.status)]}`)}
                    {multiTenant && `, ${o.tenant_name}`}, {when(o.created_at)}
                  </ItemDescription>
                </ItemContent>
                <span className="text-xs whitespace-nowrap tabular-nums">
                  {money(o.total, o.currency, mixedCurrencies)}
                </span>
              </Link>
            </Item>
          ))
        )}
      </CardContent>
    </Card>
  );
}

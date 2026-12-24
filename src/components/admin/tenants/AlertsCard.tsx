'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, ArrowRight, Bell } from '@/lib/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { TenantAlert } from '@/types/command-center.types';
import { BUTTON_SIZE, timeOf } from './format';
import { cn } from '@/lib/utils';

/**
 * Aucun defilement: les lignes qui ne tiennent pas en hauteur passent dans une
 * colonne suivante, rognee (overflow-clip). Jamais de ligne coupee en deux.
 */
export const LIST_CLASSES =
  'flex min-h-0 flex-1 flex-col flex-wrap content-start gap-2 overflow-clip mx-3 mb-3 p-0 [&>*]:w-full max-md:[&>*:nth-child(n+5)]:hidden';

/** Les lignes rognees ne recoivent pas le focus clavier; dit s'il y en a. */
export function useClippedInert(rows: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const list = ref.current;
    if (!list || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) e.target.toggleAttribute('inert', e.intersectionRatio < 0.99);
        setClipped(list.querySelector(':scope > [inert]') !== null);
      },
      { root: list, threshold: [0, 0.99] },
    );
    for (const child of list.children) observer.observe(child);
    return () => observer.disconnect();
  }, [rows]);
  return { ref, clipped };
}

export function useAlertLabel() {
  const t = useTranslations('admin.tenants.commandCenter.alerts');
  return useCallback(
    (a: TenantAlert) => t(a.kind, { count: a.count ?? 0, number: a.orderNumber ?? '' }),
    [t],
  );
}

function AlertRow({ alert }: { alert: TenantAlert }) {
  const label = useAlertLabel();
  const locale = useLocale();
  return (
    <Item variant="muted" size="sm" asChild className="gap-2 p-2">
      <Link href={alert.href}>
        <ItemMedia>
          <AlertTriangle className="size-4 text-status-warning" />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-0">
          <ItemTitle className="text-xs">{label(alert)}</ItemTitle>
          <ItemDescription className="line-clamp-1 text-xs">
            {alert.tenantName}
            {alert.createdAt && `, ${timeOf(alert.createdAt, locale)}`}
          </ItemDescription>
        </ItemContent>
        <ArrowRight className="size-3.5 text-muted-foreground" />
      </Link>
    </Item>
  );
}

export function AlertsCard({
  alerts,
  unavailable,
  isDark,
}: {
  alerts: TenantAlert[];
  unavailable: boolean;
  isDark?: boolean;
}) {
  const t = useTranslations('admin.tenants.commandCenter.alerts');
  const [showAll, setShowAll] = useState(false);
  const { ref, clipped } = useClippedInert(alerts.map((a) => a.id).join());

  return (
    <Card className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl">
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-3">
        <CardTitle className="text-sm">
          <h2 className="flex items-center gap-2">
            <Bell className="size-4" />
            {t('title')}
            {!unavailable && alerts.length > 0 && (
              <Badge variant="secondary">{alerts.length}</Badge>
            )}
          </h2>
        </CardTitle>
        {!unavailable && clipped && (
          <Button variant="ghost" className={BUTTON_SIZE} onClick={() => setShowAll(true)}>
            {t('seeAll')}
          </Button>
        )}
      </CardHeader>
      <CardContent ref={ref} className={LIST_CLASSES}>
        {unavailable || alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {unavailable ? t('unavailable') : t('empty')}
          </p>
        ) : (
          alerts.map((a) => <AlertRow key={a.id} alert={a} />)
        )}
      </CardContent>
      <Dialog open={showAll} onOpenChange={setShowAll}>
        <DialogContent className={cn('admin-shell sm:max-w-md', isDark && 'dark')}>
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
          </DialogHeader>
          <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto" data-defilement-voulu>
            {alerts.map((a) => (
              <AlertRow key={a.id} alert={a} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

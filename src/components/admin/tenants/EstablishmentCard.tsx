'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { AlertTriangle, ArrowRight, CheckCircle2, Eye, Lock, QrCode, WifiOff } from '@/lib/icons';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  deltaPercent,
  initialsFor,
  isLocked,
  isMenuOpen,
} from '@/app/admin/tenants/command-center.derive';
import { establishmentTypeLabelKey } from '@/lib/establishment-types';
import type { LocationStat, Tenant, TenantAlert } from '@/types/command-center.types';
import { cn } from '@/lib/utils';
import { BUTTON_SIZE, ICON_SIZE, brandStyle, money } from './format';
import { useAlertLabel } from './AlertsCard';

export interface TenantActions {
  onOpen: (slug: string) => void;
  onMenu: (slug: string) => void;
  onQr: (slug: string) => void;
  onSubscription: (slug: string) => void;
}

export function TenantStatusBadge({ tenant }: { tenant: Tenant }) {
  const t = useTranslations('admin.tenants.commandCenter.card');
  const [Icon, label, classes] =
    tenant.subscription_status === 'frozen'
      ? [Lock, t('frozen'), 'border-status-error/30 bg-status-error-bg text-status-error']
      : isLocked(tenant)
        ? [
            WifiOff,
            t('offline'),
            'border-status-warning/30 bg-status-warning-bg text-status-warning',
          ]
        : [
            CheckCircle2,
            t('online'),
            'border-status-success/30 bg-status-success-bg text-status-success',
          ];
  return (
    <Badge variant="outline" className={cn('shrink-0 gap-1', classes)}>
      <Icon className="size-3" />
      {label}
    </Badge>
  );
}

interface EstablishmentCardProps extends TenantActions {
  location: LocationStat;
  /** Chiffres sur la carte seulement a partir de 2 restaurants. */
  showFigures: boolean;
  mixedCurrencies: boolean;
  alert?: TenantAlert;
}

export function EstablishmentCard({
  location,
  showFigures,
  mixedCurrencies,
  alert,
  onOpen,
  onMenu,
  onQr,
  onSubscription,
}: EstablishmentCardProps) {
  const t = useTranslations('admin.tenants.commandCenter.card');
  const tType = useTranslations('onboarding');
  const alertLabel = useAlertLabel();
  const { tenant } = location;
  const locked = isLocked(tenant);
  const typeKey = establishmentTypeLabelKey(tenant.establishment_type);
  const meta = [typeKey ? tType(typeKey) : null, tenant.city].filter(Boolean).join(' - ');
  const plan = tenant.subscription_plan;
  const delta = deltaPercent(location.revenue, location.revenue_yesterday);
  const noSales = location.revenue === 0 && location.orders === 0 && location.pending === 0;

  return (
    <Card className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl pb-3">
      <div
        className="relative h-14 border-b border-foreground/20 bg-muted [@media(max-height:780px)]:h-10"
        style={brandStyle(tenant.primary_color)}
      >
        {tenant.banner_url && (
          <Image
            src={tenant.banner_url}
            alt=""
            fill
            sizes="(max-width: 1024px) 100vw, 33vw"
            className="object-cover"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 px-3">
        <Avatar className="relative -mt-6 size-12 rounded-xl bg-card ring-4 ring-card after:hidden">
          {tenant.logo_url && <AvatarImage src={tenant.logo_url} alt="" />}
          <AvatarFallback
            className="rounded-lg text-sm font-semibold"
            style={brandStyle(tenant.primary_color)}
          >
            {initialsFor(tenant.name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-[8rem] flex-1">
          <h2 className="truncate text-sm font-semibold">{tenant.name}</h2>
          {meta && <p className="text-xs text-muted-foreground">{meta}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {plan && (
            <Badge variant="secondary" className="capitalize">
              {plan}
            </Badge>
          )}
          <TenantStatusBadge tenant={tenant} />
        </div>
      </div>
      {showFigures && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 px-3">
          {location.figures_unavailable ? (
            <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
          ) : noSales ? (
            <p className="text-sm text-muted-foreground">{t('noSales')}</p>
          ) : (
            <>
              <p className="text-lg font-semibold whitespace-nowrap tabular-nums">
                {money(location.revenue, tenant.currency, mixedCurrencies)}
              </p>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {t('orders', { count: location.orders })}
                {location.pending > 0 && ` - ${t('pending', { count: location.pending })}`}
                {delta === null ? (
                  location.revenue > 0 && <Badge variant="secondary">{t('new')}</Badge>
                ) : (
                  <Badge variant={delta >= 0 ? 'success' : 'destructive'}>
                    {delta > 0 ? '+' : ''}
                    {delta} %
                  </Badge>
                )}
              </span>
            </>
          )}
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-end gap-2 px-3">
        {alert && (
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-status-warning max-xl:basis-full">
            <AlertTriangle className="size-3.5 shrink-0" />
            {alertLabel(alert)}
          </p>
        )}
        <Button
          variant="outline"
          size="icon"
          className={ICON_SIZE}
          aria-label={t('viewMenu')}
          title={t('viewMenu')}
          disabled={!isMenuOpen(tenant)}
          onClick={() => onMenu(tenant.slug)}
        >
          <Eye className="size-4" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className={ICON_SIZE}
          aria-label={t('qr')}
          title={t('qr')}
          disabled={locked}
          onClick={() => onQr(tenant.slug)}
        >
          <QrCode className="size-4" />
        </Button>
        <Button
          className={BUTTON_SIZE}
          onClick={() => (locked ? onSubscription(tenant.slug) : onOpen(tenant.slug))}
        >
          {locked ? t('subscription') : t('open')}
          <ArrowRight className="size-4" />
        </Button>
      </div>
    </Card>
  );
}

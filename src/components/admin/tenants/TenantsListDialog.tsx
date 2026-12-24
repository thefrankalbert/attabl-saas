'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Eye, QrCode } from '@/lib/icons';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  deltaPercent,
  initialsFor,
  isLocked,
  isMenuOpen,
} from '@/app/admin/tenants/command-center.derive';
import type { LocationStat, TenantAlert } from '@/types/command-center.types';
import { cn } from '@/lib/utils';
import { ICON_SIZE, brandStyle, money } from './format';
import { useAlertLabel } from './AlertsCard';
import { TenantStatusBadge, type TenantActions } from './EstablishmentCard';

interface TenantsListDialogProps extends Pick<
  TenantActions,
  'onOpen' | 'onMenu' | 'onQr' | 'onSubscription'
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locations: LocationStat[];
  alerts: TenantAlert[];
  mixedCurrencies: boolean;
  isDark: boolean;
}

export function TenantsListDialog({
  open,
  onOpenChange,
  locations,
  alerts,
  mixedCurrencies,
  isDark,
  onOpen,
  onMenu,
  onQr,
  onSubscription,
}: TenantsListDialogProps) {
  const t = useTranslations('admin.tenants.commandCenter.tenantsDialog');
  const tCard = useTranslations('admin.tenants.commandCenter.card');
  const alertLabel = useAlertLabel();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = q
    ? locations.filter(
        ({ tenant }) =>
          tenant.name.toLowerCase().includes(q) || tenant.slug.toLowerCase().includes(q),
      )
    : locations;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('admin-shell sm:max-w-2xl', isDark && 'dark')}>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('subtitle', { count: locations.length })}</DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          autoFocus
        />
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('noResults', { query })}
          </p>
        ) : (
          <ul className="flex max-h-[60dvh] flex-col gap-1 overflow-y-auto" data-defilement-voulu>
            {filtered.map((loc) => {
              const { tenant } = loc;
              const locked = isLocked(tenant);
              const delta = deltaPercent(loc.revenue, loc.revenue_yesterday);
              const alert = alerts.find((a) => a.tenantId === tenant.id);
              return (
                <li key={tenant.id} className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    className="h-auto min-w-0 flex-1 justify-start gap-3 px-2 py-2 text-left font-normal"
                    onClick={() => {
                      onOpenChange(false);
                      (locked ? onSubscription : onOpen)(tenant.slug);
                    }}
                  >
                    <Avatar className="size-9">
                      {tenant.logo_url && <AvatarImage src={tenant.logo_url} alt="" />}
                      <AvatarFallback
                        className="text-xs font-semibold"
                        style={brandStyle(tenant.primary_color)}
                      >
                        {initialsFor(tenant.name)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{tenant.name}</span>
                      <span className="hidden truncate text-xs text-muted-foreground sm:block">
                        {tenant.slug}.attabl.com
                      </span>
                      {alert && (
                        <span className="block truncate text-xs text-status-warning">
                          {alertLabel(alert)}
                        </span>
                      )}
                    </span>
                    {tenant.subscription_plan && (
                      <Badge variant="secondary" className="hidden capitalize sm:inline-flex">
                        {tenant.subscription_plan}
                      </Badge>
                    )}
                    <TenantStatusBadge tenant={tenant} />
                    <span className="text-right text-sm whitespace-nowrap tabular-nums">
                      {loc.figures_unavailable ? (
                        <span className="text-muted-foreground">-</span>
                      ) : (
                        <>
                          {money(loc.revenue, tenant.currency, mixedCurrencies)}
                          <span className="block text-xs text-muted-foreground">
                            {tCard('orders', { count: loc.orders })}
                            {loc.pending > 0 && ` - ${tCard('pending', { count: loc.pending })}`}
                            {delta !== null && ` - ${delta > 0 ? '+' : ''}${delta} %`}
                          </span>
                        </>
                      )}
                    </span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={ICON_SIZE}
                    disabled={!isMenuOpen(tenant)}
                    aria-label={t('openMenu', { name: tenant.name })}
                    title={t('openMenu', { name: tenant.name })}
                    onClick={() => {
                      onOpenChange(false);
                      onMenu(tenant.slug);
                    }}
                  >
                    <Eye className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={ICON_SIZE}
                    disabled={locked}
                    aria-label={`${tCard('qr')} - ${tenant.name}`}
                    title={tCard('qr')}
                    onClick={() => {
                      onOpenChange(false);
                      onQr(tenant.slug);
                    }}
                  >
                    <QrCode className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

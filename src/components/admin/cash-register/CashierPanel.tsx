'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, LockIcon, WifiOff01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Item, ItemContent, ItemDescription, ItemMedia } from '@/components/ui/item';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { actionDeclareCount, actionOpenCash } from '@/app/actions/cash-session';
import { cashKeys, useMyCash } from '@/hooks/queries/useCashRegister';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useOrderOutbox } from '@/hooks/useOrderOutbox';
import { formatCurrencyMinor, toMinorUnits } from '@/lib/utils/money';
import type { CurrencyCode } from '@/types/admin.types';

interface CashierPanelProps {
  tenantId: string;
  currency: CurrencyCode;
  /** Gerant : peut changer le fond du jour a l'ouverture. */
  canClose: boolean;
}

const parseMajor = (raw: string): number | null => {
  const n = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Ouvrir la caisse et declarer le comptage, A L'AVEUGLE : aucun attendu ni
 * ecart n'est affiche (la base ne les rend pas au caissier). Une seule
 * declaration ; un nouveau comptage se demande au gerant. Hors ligne, ou si
 * des ventes attendent encore d'etre envoyees, le comptage est bloque : elles
 * compteraient sinon dans la caisse suivante.
 */
export default function CashierPanel({ tenantId, currency, canClose }: CashierPanelProps) {
  const t = useTranslations('cashRegister');
  const locale = useLocale();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: view, isLoading, error } = useMyCash(tenantId, true);
  const { isOnline } = useNetworkStatus();
  const { pending } = useOrderOutbox();
  const [float, setFloat] = useState('');
  const [counted, setCounted] = useState('');
  const [busy, setBusy] = useState(false);
  const fmt = (minor: number) => formatCurrencyMinor(minor, currency);

  const refresh = () => queryClient.invalidateQueries({ queryKey: cashKeys.all(tenantId) });

  const open = async () => {
    const major = float.trim() === '' ? null : parseMajor(float);
    if (float.trim() !== '' && major === null) return;
    setBusy(true);
    const res = await actionOpenCash(
      tenantId,
      major === null ? undefined : toMinorUnits(major, currency),
    );
    setBusy(false);
    if (!res.success) {
      toast({ title: t('openError'), description: res.error, variant: 'destructive' });
      return;
    }
    setFloat('');
    toast({ title: t('opened') });
    await refresh();
  };

  const declare = async () => {
    const major = parseMajor(counted);
    if (major === null || !view?.session) return;
    setBusy(true);
    const res = await actionDeclareCount(tenantId, view.session.id, toMinorUnits(major, currency));
    setBusy(false);
    if (!res.success) {
      toast({ title: t('countError'), description: res.error, variant: 'destructive' });
      return;
    }
    setCounted('');
    toast({ title: t('countSent') });
    await refresh();
  };

  const blocked = !isOnline || pending > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('myCashTitle')}</CardTitle>
        <CardDescription>{t(canClose ? 'myCashDescManager' : 'myCashDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p className="text-sm text-status-error">{t('loadError')}</p>
        ) : isLoading || !view ? (
          <p className="text-sm text-app-text-muted">{t('loading')}</p>
        ) : !view.session ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void open();
            }}
          >
            <p className="text-sm text-app-text">
              {t('defaultFloat', { amount: fmt(view.defaultFloat) })}
            </p>
            {canClose && (
              <FieldGroup>
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel htmlFor="cash-open-float">{t('todayFloatLabel')}</FieldLabel>
                  </FieldContent>
                  <div className="flex @md/field-group:w-40! @md/field-group:shrink-0">
                    <Input
                      id="cash-open-float"
                      inputMode="decimal"
                      value={float}
                      onChange={(e) => setFloat(e.target.value)}
                      placeholder={t('todayFloatPlaceholder')}
                    />
                  </div>
                </Field>
              </FieldGroup>
            )}
            <Button type="submit" className="min-h-[44px] w-full sm:w-auto" disabled={busy}>
              {busy && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-1.5 animate-spin"
                  aria-hidden
                />
              )}
              {t('openButton')}
            </Button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-app-text">
              {t('openedBy', {
                name: view.session.openedByName ?? t('deletedAccount'),
                time: new Date(view.session.openedAt).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </p>
            <p className="text-sm text-app-text-secondary">
              {t('openingFloat', { amount: fmt(view.session.openingFloat) })}
            </p>
            {view.session.counted ? (
              <Item variant="outline" size="sm">
                <ItemMedia>
                  <HugeiconsIcon icon={LockIcon} size={16} strokeWidth={1.5} aria-hidden />
                </ItemMedia>
                <ItemContent>
                  <ItemDescription className="line-clamp-none text-app-text">
                    {t('alreadyCounted')}
                  </ItemDescription>
                </ItemContent>
              </Item>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void declare();
                }}
              >
                <FieldGroup>
                  <Field orientation="responsive">
                    <FieldContent className="flex-1">
                      <FieldLabel htmlFor="cash-count">{t('countLabel')}</FieldLabel>
                      <FieldDescription>{t('countHelp')}</FieldDescription>
                    </FieldContent>
                    <div className="flex @md/field-group:w-40! @md/field-group:shrink-0">
                      <Input
                        id="cash-count"
                        inputMode="decimal"
                        value={counted}
                        onChange={(e) => setCounted(e.target.value)}
                        placeholder={t('countPlaceholder')}
                        disabled={blocked}
                      />
                    </div>
                  </Field>
                </FieldGroup>
                {blocked && (
                  <p role="status" className="flex items-start gap-2 text-sm text-[var(--warning)]">
                    <HugeiconsIcon
                      icon={WifiOff01Icon}
                      size={16}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      aria-hidden
                    />
                    {!isOnline ? t('countOffline') : t('countPending', { count: pending })}
                  </p>
                )}
                <Button
                  type="submit"
                  className="min-h-[44px] w-full sm:w-auto"
                  disabled={busy || blocked || parseMajor(counted) === null}
                >
                  {busy && (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={16}
                      strokeWidth={1.5}
                      className="mr-1.5 animate-spin"
                      aria-hidden
                    />
                  )}
                  {t('countButton')}
                </Button>
              </form>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

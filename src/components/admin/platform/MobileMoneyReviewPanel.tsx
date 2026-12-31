'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Alert02Icon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type {
  MobileMoneyReview,
  MobileMoneyReviewItem,
} from '@/services/mobile-money-review.service';
import { cn } from '@/lib/utils';
import { ACCENT, Carte, CHOIX, DISCRET, FENETRE } from './espace/morceaux';
import {
  fcfa,
  MobileMoneyConfirmDialog,
  type MobileMoneyDecision,
} from './MobileMoneyConfirmDialog';
import { MobileMoneyBalanceDialog } from './MobileMoneyBalanceDialog';
import { MobileMoneyOrphanList } from './MobileMoneyOrphanList';
import { useFocusReturn } from './use-focus-return';

/** Telephone muet au-dela : alerte affichee. */
const SILENT_MS = 6 * 3600 * 1000;
const REFUSE_REASONS = ['notFound', 'wrongAmount', 'alreadyUsed'] as const;

/**
 * Onglet "Paiements a regarder" : seulement les paiements d'abonnement Orange
 * Money que le rapprochement automatique n'a pas regles, et l'etat du telephone.
 */
export function MobileMoneyReviewPanel({
  review,
  now,
  pending,
  onDecide,
  onSetBalance,
}: {
  review: MobileMoneyReview;
  /** Heure de rendu serveur (ISO) : pas de Date.now() au rendu (hydratation). */
  now: string;
  pending: boolean;
  onDecide: (decision: MobileMoneyDecision, done: () => void) => void;
  onSetBalance: (deviceId: string, balanceCents: number, done: () => void) => void;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.mobileMoney');
  const locale = useLocale();
  const [toConfirm, setToConfirm] = useState<MobileMoneyReviewItem | null>(null);
  const [toRefuse, setToRefuse] = useState<MobileMoneyReviewItem | null>(null);
  const [balanceFor, setBalanceFor] = useState<string | null>(null);
  const [refuseReason, setRefuseReason] = useState<(typeof REFUSE_REASONS)[number]>('notFound');

  const nowMs = new Date(now).getTime();
  const device = review.devices[0] ?? null;
  const lastSignal = device
    ? Math.max(
        device.lastPingAt ? new Date(device.lastPingAt).getTime() : 0,
        device.lastSmsAt ? new Date(device.lastSmsAt).getTime() : 0,
      )
    : 0;
  const silent = !device || nowMs - lastSignal > SILENT_MS;

  const formula = (i: MobileMoneyReviewItem) =>
    t(i.billingInterval === 'yearly' ? 'formulaYear' : 'formulaMonth', {
      plan: i.plan.charAt(0).toUpperCase() + i.plan.slice(1),
    });
  const reasonText = (i: MobileMoneyReviewItem) =>
    t.has(`reasons.${i.reason}`)
      ? t(`reasons.${i.reason}`, { amount: fcfa(i.received ?? 0) })
      : i.reason;
  // Numero du payeur et cause d'un gel en cours : de quoi decider sans ouvrir la base.
  const details = (i: MobileMoneyReviewItem) => (
    <>
      <p className="text-xs text-app-text-muted">{t('payerCol', { phone: i.payerMsisdn })}</p>
      {i.smsPayerMsisdn && i.smsPayerMsisdn !== i.payerMsisdn && (
        <p className="text-xs text-status-warning">{t('smsPayer', { phone: i.smsPayerMsisdn })}</p>
      )}
      {i.freezeReason && (
        <p className="text-xs text-status-error">
          {t('freezeCause', {
            cause: t.has(`freezeReasons.${i.freezeReason}`)
              ? t(`freezeReasons.${i.freezeReason}`)
              : i.freezeReason,
          })}
        </p>
      )}
    </>
  );

  const actions = (i: MobileMoneyReviewItem) => (
    <div className="flex gap-2">
      <Button
        size="sm"
        className={cn(ACCENT, 'min-h-11 flex-1 lg:min-h-9')}
        disabled={pending}
        onClick={() => setToConfirm(i)}
      >
        {t('confirm')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="min-h-11 flex-1 lg:min-h-9"
        disabled={pending}
        onClick={() => setToRefuse(i)}
      >
        {t('refuse')}
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight">{t('title')}</h2>
          <Badge variant={review.items.length > 0 ? 'warning' : 'secondary'}>
            {review.items.length}
          </Badge>
        </div>
        <p className="mt-1 text-[13px] text-app-text-muted max-md:text-sm">{t('subtitle')}</p>
      </div>

      <Alert
        className={
          silent
            ? 'border-status-error/40 bg-status-error-bg [&>svg]:text-status-error'
            : 'border-foreground/[0.09] bg-app-card [&>svg]:text-status-success dark:border-foreground/[0.07] dark:bg-foreground/[0.03]'
        }
      >
        <HugeiconsIcon icon={silent ? Alert02Icon : CheckmarkCircle02Icon} className="size-4" />
        <AlertTitle>{t(silent ? 'deviceSilent' : 'deviceOk')}</AlertTitle>
        <AlertDescription>
          {device && lastSignal > 0
            ? t('deviceLast', {
                date: new Date(lastSignal).toLocaleString(locale, {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                count: review.autoConfirmed30d,
              })
            : t('deviceNever')}
        </AlertDescription>
      </Alert>

      {!review.balanceKeyConfigured && (
        <p className="text-sm text-status-warning">{t('balanceKeyMissing')}</p>
      )}

      {device && (
        <Carte className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p
            className={
              device.balanceSet ? 'text-sm text-app-text-muted' : 'text-sm text-status-warning'
            }
          >
            {t(device.balanceSet ? 'balanceOk' : 'balanceMissing')}
          </p>
          <Button
            size="sm"
            variant="ghost"
            className={cn(DISCRET, 'min-h-11 shrink-0 text-[13px] lg:min-h-9')}
            disabled={pending}
            onClick={() => setBalanceFor(device.deviceId)}
          >
            {t('balanceButton')}
          </Button>
        </Carte>
      )}

      {review.items.length === 0 ? (
        <p className="py-8 text-center text-sm text-app-text-muted">{t('empty')}</p>
      ) : (
        <>
          <div className="space-y-3 lg:hidden">
            {review.items.map((i) => (
              <Carte key={i.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{i.restaurant}</p>
                    <p className="text-xs text-app-text-muted">{formula(i)}</p>
                  </div>
                  <p className="font-semibold tabular-nums">{fcfa(i.expected)}</p>
                </div>
                <p className="text-sm text-status-warning">{reasonText(i)}</p>
                <p className="font-mono text-sm break-all">{i.transactionRef}</p>
                {details(i)}
                {actions(i)}
              </Carte>
            ))}
          </div>

          <Carte className="max-lg:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('colRestaurant')}</TableHead>
                  <TableHead>{t('colAmount')}</TableHead>
                  <TableHead>{t('colTransaction')}</TableHead>
                  <TableHead>{t('colProblem')}</TableHead>
                  <TableHead className="w-48" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {review.items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <div className="font-medium">{i.restaurant}</div>
                      <div className="text-xs text-app-text-muted">{formula(i)}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {fcfa(i.expected)}
                    </TableCell>
                    <TableCell className="text-sm">
                      <div className="font-mono break-all">{i.transactionRef}</div>
                      {details(i)}
                    </TableCell>
                    <TableCell className="text-sm text-status-warning">{reasonText(i)}</TableCell>
                    <TableCell>{actions(i)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Carte>
        </>
      )}

      <MobileMoneyOrphanList sms={review.orphanSms} />

      <MobileMoneyBalanceDialog
        key={`solde-${balanceFor ?? 'aucun'}`}
        deviceId={balanceFor}
        pending={pending}
        onClose={() => setBalanceFor(null)}
        onSave={onSetBalance}
      />

      <MobileMoneyConfirmDialog
        key={`confirmer-${toConfirm?.id ?? 'aucun'}`}
        item={toConfirm}
        pending={pending}
        onClose={() => setToConfirm(null)}
        onDecide={onDecide}
      />

      <Dialog open={toRefuse !== null} onOpenChange={(o) => !o && setToRefuse(null)}>
        <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-sm')}>
          <DialogHeader>
            <DialogTitle>
              {t('refuseTitle', { restaurant: toRefuse?.restaurant ?? '' })}
            </DialogTitle>
            <DialogDescription>{t('refuseHint')}</DialogDescription>
          </DialogHeader>
          <Select
            value={refuseReason}
            onValueChange={(v) => setRefuseReason(v as (typeof REFUSE_REASONS)[number])}
          >
            <SelectTrigger aria-label={t('refuseReasonLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={CHOIX}>
              {REFUSE_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {t(`refuseReasons.${r}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button
              variant="destructive"
              className="min-h-11 w-full"
              disabled={pending}
              onClick={() =>
                toRefuse &&
                onDecide(
                  {
                    paymentId: toRefuse.id,
                    decision: 'refuse',
                    reason: t(`refuseReasons.${refuseReason}`),
                  },
                  () => setToRefuse(null),
                )
              }
            >
              {t('refuseSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

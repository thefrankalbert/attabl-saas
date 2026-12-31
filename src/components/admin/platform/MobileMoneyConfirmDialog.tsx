'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { MobileMoneyReviewItem } from '@/services/mobile-money-review.service';
import { cn } from '@/lib/utils';
import { ACCENT, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';

export type MobileMoneyDecision =
  | {
      paymentId: string;
      decision: 'confirm';
      receivedAmount: number;
      reason?: string;
      extraTransactionRefs?: string[];
    }
  | { paymentId: string; decision: 'refuse'; reason: string };

export const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')} FCFA`;

/**
 * Confirmation manuelle d'un paiement Orange Money. Une raison est exigee
 * quand le montant differe, quand aucun SMS n'est rattache, ou quand le
 * paiement a ete fait en plusieurs envois (la base l'exige aussi).
 */
export function MobileMoneyConfirmDialog({
  item,
  pending,
  onClose,
  onDecide,
}: {
  item: MobileMoneyReviewItem | null;
  pending: boolean;
  onClose: () => void;
  onDecide: (decision: MobileMoneyDecision, done: () => void) => void;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.mobileMoney');
  // L'etat est remis a zero a chaque ouverture : le parent change la `key`.
  const [received, setReceived] = useState(item ? String(item.received ?? item.expected) : '');
  const [reason, setReason] = useState('');
  const [extra, setExtra] = useState('');

  const extraRefs = extra
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
  const gap = item !== null && received !== '' && Number(received) !== item.expected;
  const needsReason = gap || (item !== null && !item.hasSms) || extraRefs.length > 0;
  const reasonLabel = gap
    ? t('gapLabel', { amount: fcfa(item?.expected ?? 0) })
    : item && !item.hasSms
      ? t('noSmsLabel')
      : t('refuseReasonLabel');

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-sm')}>
        <DialogHeader>
          <DialogTitle>{t('confirmTitle', { restaurant: item?.restaurant ?? '' })}</DialogTitle>
          <DialogDescription>{item?.transactionRef}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="mm-received">{t('receivedLabel')}</Label>
          <Input
            id="mm-received"
            inputMode="numeric"
            value={received}
            onChange={(e) => setReceived(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mm-extra">{t('extraRefsLabel')}</Label>
          <Input
            id="mm-extra"
            autoComplete="off"
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
          />
          <p className="text-xs text-app-text-muted">{t('extraRefsHint')}</p>
        </div>
        {needsReason && (
          <div className="space-y-1.5">
            <Label htmlFor="mm-reason" className="text-status-warning">
              {reasonLabel}
            </Label>
            <Input id="mm-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="text-xs text-app-text-muted">{t('reasonShownHint')}</p>
          </div>
        )}
        <DialogFooter>
          <Button
            className={cn(ACCENT, 'min-h-11 w-full')}
            disabled={pending || received === '' || (needsReason && reason.trim() === '')}
            onClick={() =>
              item &&
              onDecide(
                {
                  paymentId: item.id,
                  decision: 'confirm',
                  receivedAmount: Number(received),
                  reason: needsReason ? reason.trim() : undefined,
                  extraTransactionRefs: extraRefs.length > 0 ? extraRefs : undefined,
                },
                onClose,
              )
            }
          >
            {t('confirmSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

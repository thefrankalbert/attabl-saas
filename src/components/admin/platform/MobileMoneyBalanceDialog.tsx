'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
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
import { parseBalanceCents } from '@/lib/billing/orange-money/parse-sms';
import { cn } from '@/lib/utils';
import { ACCENT, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';

/**
 * Saisie du solde REEL du compte Orange Money d'ATTABL : seule source sure de
 * la reference de solde (jamais le solde annonce par un SMS non verifie).
 */
export function MobileMoneyBalanceDialog({
  deviceId,
  pending,
  onClose,
  onSave,
}: {
  deviceId: string | null;
  pending: boolean;
  onClose: () => void;
  onSave: (deviceId: string, balanceCents: number, done: () => void) => void;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.mobileMoney');
  const locale = useLocale();
  const [value, setValue] = useState('');
  const cents = parseBalanceCents(value);

  return (
    <Dialog open={deviceId !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-sm')}>
        <DialogHeader>
          <DialogTitle>{t('balanceTitle')}</DialogTitle>
          <DialogDescription>{t('balanceHint')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="mm-balance">{t('balanceLabel')}</Label>
          <Input
            id="mm-balance"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {cents !== null && (
            <p className="text-xs text-app-text-muted tabular-nums">
              {t('balanceRead', {
                amount: (cents / 100).toLocaleString(locale, { minimumFractionDigits: 2 }),
              })}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button
            className={cn(ACCENT, 'min-h-11 w-full')}
            disabled={pending || cents === null}
            onClick={() => deviceId && cents !== null && onSave(deviceId, cents, onClose)}
          >
            {t('balanceSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

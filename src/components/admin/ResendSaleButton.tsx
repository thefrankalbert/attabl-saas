'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Loader2 } from '@/lib/icons';
import { logger } from '@/lib/logger';
import type { OutboxEntry } from '@/lib/offline/outbox';
import { getOrderOutbox } from '@/lib/offline/outbox-idb';
import { OUTBOX_CHANGED_EVENT } from '@/lib/offline/submit-order';
import { resendSale } from '@/lib/offline/resend-sale';
import { formatCurrencyMinor } from '@/lib/utils/money';

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

interface Props {
  entry: OutboxEntry;
  /** "Vente - Table 5" : le bouton doit dire laquelle sans la ligne autour. */
  title: string;
}

/** Renvoie UNE vente de la liste. Elle n'en sort que si le serveur la confirme. */
export function ResendSaleButton({ entry, title }: Props) {
  const t = useTranslations('common.rejectedOrders');
  const tc = useTranslations('common');
  const servedId = useId();
  const [served, setServed] = useState(true);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const money = (minor: number) => formatCurrencyMinor(minor, entry.detail?.currency);

  const send = async () => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    const result = await resendSale(entry, served);

    if (result.kind === 'unreachable') {
      setProblem(t('resendUnreachable'));
      setSending(false);
      return;
    }
    if (result.kind === 'refused') {
      const names = (result.details ?? []).filter((detail) => !UUID.test(detail)).join(', ');
      setProblem(
        t('resendRefused', {
          reason: [result.reason ?? t('refused'), names && `(${names})`].filter(Boolean).join(' '),
        }),
      );
      setSending(false);
      return;
    }

    // Le message reste jusqu'a ce que le caissier le ferme : il dit quoi faire de l'argent.
    const warning = result.due
      ? t('resendDue', { amount: money(result.due) })
      : result.unpaid
        ? t('resendUnpaid')
        : result.excess
          ? t('resendExcess', { amount: money(result.excess) })
          : null;
    const show = warning ? toast.warning : toast.success;
    show(
      [t(result.already ? 'resendAlready' : 'resendDone'), result.orderNumber]
        .filter(Boolean)
        .join(' '),
      { description: warning ?? undefined, duration: Infinity, closeButton: true },
    );
    try {
      await getOrderOutbox()?.clearRejected([entry.id]);
    } catch (err) {
      // Elle reste affichee : la renvoyer n'ajoute rien, le serveur la reconnait.
      logger.error('Resent sale could not leave the list', { err });
    }
    setSending(false);
    window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
  };

  return (
    <div className="space-y-2 pt-1">
      {problem && (
        <p role="alert" className="break-words text-status-error">
          {problem}
        </p>
      )}
      <AlertDialog onOpenChange={(open) => open && setServed(true)}>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            aria-label={t('resendLabel', { title })}
            className="min-h-[44px]"
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('resend')}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('resendTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('resendDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex min-h-[44px] items-center gap-3">
            <Checkbox
              id={servedId}
              checked={served}
              onCheckedChange={(checked) => setServed(checked === true)}
            />
            <Label htmlFor={servedId} className="leading-snug">
              {t(served ? 'servedYes' : 'servedNo')}
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void send()}>{t('resend')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

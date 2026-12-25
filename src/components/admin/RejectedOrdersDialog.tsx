'use client';

import { useLocale, useTranslations } from 'next-intl';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { OutboxEntry } from '@/lib/offline/outbox';
import { canResend } from '@/lib/offline/resend-sale';
import { formatCurrencyMinor } from '@/lib/utils/money';
import { ResendSaleButton } from '@/components/admin/ResendSaleButton';
import { usePaymentMethodLabel } from '@/hooks/usePaymentMethodLabel';
import { useSaleNoticeText } from '@/hooks/useSaleNoticeText';

/** Corps mis en file par la caisse (vente) ou l'ecran de paiement. */
interface QueuedBody {
  type?: string;
  table_number?: string;
  room_number?: string;
  delivery_address?: string;
  notes?: string;
  coupon_code?: string;
  items?: Array<{ quantity?: number }>;
  payment_method?: string;
  payment_reference?: string;
  method?: string;
  reference?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: OutboxEntry[];
  /** Efface la liste : l'operateur a tout ressaisi. */
  onDone: () => void;
}

/**
 * Ventes et paiements jamais envoyes. Seul endroit ou ils existent encore : la liste
 * ne s'efface que sur "Vider la liste", apres confirmation, jamais en fermant la fenetre.
 */
export function RejectedOrdersDialog({ open, onOpenChange, entries, onDone }: Props) {
  const t = useTranslations('common.rejectedOrders');
  const tc = useTranslations('common');
  const methodLabel = usePaymentMethodLabel();
  const noticeText = useSaleNoticeText();
  const locale = useLocale();
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });

  // Seules les ventes et les paiements se ressaisissent. Un statut ou un serveur de table
  // d'il y a plusieurs heures se verifie a l'ecran : une ligne suffit.
  const sales = entries.flatMap((entry) => {
    const body = (entry.body ?? {}) as QueuedBody;
    return body.items || body.type === 'pay' ? [{ entry, body }] : [];
  });
  const updates = entries.length - sales.length;

  // Annonce avant d'effacer. Une vente deja envoyee ne se perd pas : hors du total.
  // Un paiement seul ou une ancienne vente n'a pas de somme lisible : "au moins".
  const unsent = sales.filter(({ entry }) => !entry.notice);
  const total = unsent.reduce((sum, { entry }) => sum + (entry.detail?.amountMinor ?? 0), 0);
  const partialTotal = unsent.some(({ entry }) => entry.detail?.amountMinor === undefined);

  const describe = ({ entry, body }: { entry: OutboxEntry; body: QueuedBody }) => {
    const place = body.table_number
      ? t('table', { name: body.table_number })
      : body.room_number
        ? t('room', { name: body.room_number })
        : null;
    // Entree d'avant cette version : seul le nombre d'articles est connu.
    const count = (body.items ?? []).reduce((sum, item) => sum + (item.quantity ?? 1), 0);
    const method = body.payment_method ?? body.method;
    const reference = body.payment_reference ?? body.reference;
    return {
      title: [body.items ? t('sale') : t('payment'), place].filter(Boolean).join(' - '),
      lines: [
        ...(entry.detail?.lines ?? (count > 0 ? [t('itemCount', { count })] : [])),
        body.delivery_address,
        body.notes,
        body.coupon_code && t('coupon', { code: body.coupon_code }),
        entry.detail?.tip && t('tip', { amount: entry.detail.tip }),
      ].filter(Boolean),
      // Deja encaissee ou pas : sinon le client pourrait payer deux fois.
      paid: method ? [methodLabel(method), reference].filter(Boolean).join(' - ') : t('unpaid'),
      reason: entry.notice
        ? [t('resendDone'), entry.notice.orderNumber].filter(Boolean).join(' ')
        : entry.lastError === 'expired'
          ? t('expired')
          : t('refused'),
    };
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 flex-1 divide-y divide-app-border overflow-y-auto">
          {sales.map(({ entry, body }) => {
            const { title, lines, paid, reason } = describe({ entry, body });
            return (
              <li key={entry.id} className="space-y-1 py-3 text-sm">
                <div className="flex items-baseline justify-between gap-3 font-medium text-app-text">
                  <span className="min-w-0 break-words">{title}</span>
                  <span className="shrink-0 tabular-nums">{entry.detail?.amount}</span>
                </div>
                {lines.map((line, i) => (
                  <p key={i} className="break-words text-app-text">
                    {line}
                  </p>
                ))}
                <p className="break-words font-medium text-app-text">{paid}</p>
                <p className="text-app-text-secondary">
                  {time.format(entry.createdAt)} - {reason}
                </p>
                {entry.notice && (
                  <p className="break-words font-medium text-status-error">
                    {noticeText(entry.notice, entry)}
                  </p>
                )}
                {canResend(entry) ? (
                  <ResendSaleButton entry={entry} title={title} />
                ) : (
                  !entry.notice && (
                    <p className="text-app-text-secondary">
                      {t(body.items ? 'manualSale' : 'manualPayment')}
                    </p>
                  )
                )}
              </li>
            );
          })}
          {updates > 0 && (
            <li className="py-3 text-sm text-app-text">{t('updates', { count: updates })}</li>
          )}
        </ul>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc('aria.close')}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button">{t('done')}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('confirmTitle')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t('confirmDescription', { count: entries.length })}
                  {total > 0 && (
                    <span className="mt-2 block font-medium">
                      {t(partialTotal ? 'confirmTotalAtLeast' : 'confirmTotal', {
                        amount: formatCurrencyMinor(
                          total,
                          unsent.find(({ entry }) => entry.detail?.currency)?.entry.detail
                            ?.currency,
                        ),
                      })}
                    </span>
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={onDone}>{t('done')}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

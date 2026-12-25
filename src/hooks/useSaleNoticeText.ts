'use client';

import { useTranslations } from 'next-intl';
import type { OutboxEntry, SaleNotice } from '@/lib/offline/outbox';
import { usePaymentMethodLabel } from '@/hooks/usePaymentMethodLabel';
import { formatCurrencyMinor } from '@/lib/utils/money';

/** Phrases a lire apres l'envoi d'une vente, au clic comme en arriere-plan. */
export function useSaleNoticeText() {
  const t = useTranslations('common.rejectedOrders');
  const label = usePaymentMethodLabel();
  return (notice: SaleNotice, entry: OutboxEntry): string => {
    const money = (minor: number) => formatCurrencyMinor(minor, entry.detail?.currency);
    return [
      notice.due && t('resendDue', { amount: money(notice.due) }),
      notice.excess && t('resendExcess', { amount: money(notice.excess) }),
      notice.overbooked && t('resendOverbooked', { amount: money(notice.overbooked) }),
      notice.unpaid && t('resendUnpaid'),
      notice.recordedMethod && t('resendOtherMethod', { method: label(notice.recordedMethod) }),
    ]
      .filter(Boolean)
      .join(' ');
  };
}

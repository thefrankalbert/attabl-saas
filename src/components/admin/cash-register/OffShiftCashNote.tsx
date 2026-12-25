'use client';

import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { formatCurrencyMinor } from '@/lib/utils/money';
import type { OffShiftCash } from '@/services/cash-session.service';
import type { CurrencyCode } from '@/types/admin.types';

/** Especes validees trop tard pour la caisse precedente, hors de tout attendu (gerant). */
export default function OffShiftCashNote({
  offShiftCash,
  offShiftSince,
  currency,
}: OffShiftCash & { currency: CurrencyCode }) {
  const t = useTranslations('cashRegister');
  const locale = useLocale();
  const timeZone = useTimeZone();
  if (offShiftCash === 0 || !offShiftSince) return null;
  return (
    <p className="text-sm text-[var(--warning)]">
      {t(offShiftCash > 0 ? 'offShiftCashIn' : 'offShiftCashOut', {
        amount: formatCurrencyMinor(Math.abs(offShiftCash), currency),
        date: new Date(offShiftSince).toLocaleString(locale, {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZone,
        }),
      })}
    </p>
  );
}

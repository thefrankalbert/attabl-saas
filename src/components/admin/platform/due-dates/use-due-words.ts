'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { formatCurrency } from '@/lib/utils/currency';
import type { DueDate } from '@/lib/billing/due-dates';

const PLANS: Record<string, string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
  enterprise: 'Enterprise',
};

/** Phrases partagees par la ligne et son menu. */
export function useDueWords() {
  const t = useTranslations('admin.platform.dueDates');
  const format = useFormatter();
  const locale = useLocale();

  const day = (iso: string, year = false) => {
    const text = format.dateTime(new Date(iso), {
      day: 'numeric',
      month: 'short',
      year: year ? 'numeric' : undefined,
      timeZone: 'UTC',
    });
    return locale.startsWith('fr') ? text.replace(/^1 /, '1er ') : text;
  };

  const planName = (plan: string | null) => (plan && PLANS[plan]) || t('planUnknown');

  return {
    t,
    day,
    planName,
    planLine(d: DueDate) {
      const plan = planName(d.plan);
      if (d.paidMonths) return t('planMonths', { plan, count: d.paidMonths });
      return t(d.onTrial ? 'planTrial' : 'planNoDuration', { plan });
    },
    lastReminder(d: DueDate) {
      return d.lastReminderAt
        ? t('lastReminder', { date: day(d.lastReminderAt) })
        : t('noReminder');
    },
    lastPayment(d: DueDate) {
      const p = d.lastPayment;
      if (!p) return t('noPayment');
      if (p.method === 'card') return t('lastCardPayment', { date: day(p.date) });
      const noDecimals = p.currency === 'XOF' || p.currency === 'XAF';
      const amount = formatCurrency(noDecimals ? p.amount : p.amount / 100, p.currency);
      const known = ['cash', 'bank_transfer', 'mobile_money', 'orange_money', 'check'];
      const method = t(`methods.${known.includes(p.method) ? p.method : 'other'}`);
      return t('lastPayment', { date: day(p.date), amount, method });
    },
  };
}

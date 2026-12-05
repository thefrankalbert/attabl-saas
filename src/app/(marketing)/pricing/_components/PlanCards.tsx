'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { PAGE_CONTAINER } from '@/components/marketing/page/MarketingPage';
import { PLAN_AMOUNTS, PLAN_TOTALS, approxPricePerDay } from '@/lib/billing/pricing';
import { cn } from '@/lib/utils';
import type { BillingPeriod } from '../pricing-data';

type PaidKey = 'starter' | 'pro' | 'business';

const PLANS: {
  key: PaidKey | 'enterprise';
  featCount: number;
  cta: string;
  href: string;
  dark: boolean;
}[] = [
  { key: 'starter', featCount: 5, cta: 'button', href: '/signup', dark: false },
  { key: 'pro', featCount: 10, cta: 'button', href: '/signup', dark: true },
  { key: 'business', featCount: 5, cta: 'primaryButton', href: '/signup', dark: false },
  { key: 'enterprise', featCount: 6, cta: 'button', href: '/contact', dark: false },
];

export function PlanCards({ effectivePeriod }: { effectivePeriod: BillingPeriod }) {
  const t = useTranslations('marketing.pricing');
  const locale = useLocale();
  const fmt = (n: number) => new Intl.NumberFormat(locale).format(n);
  const suffix = t('priceSuffix');

  return (
    <section className="text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'pt-12 lg:pt-16')}>
        <h2 className="sr-only">{t('hero.eyebrow')}</h2>
        <div className="overflow-x-clip border-t border-trait">
          <div className="-mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const paid = plan.key !== 'enterprise';
              const perMonth = paid ? PLAN_AMOUNTS[plan.key as PaidKey][effectivePeriod] : null;
              const total = paid ? PLAN_TOTALS[plan.key as PaidKey][effectivePeriod] : null;
              const perDay = perMonth != null ? approxPricePerDay(perMonth) : null;
              const feats = Array.from({ length: plan.featCount }, (_, i) => `f${i + 1}`);
              const soft = plan.dark ? 'text-white/65' : 'text-encre/60 dark:text-white/60';

              return (
                <div
                  key={plan.key}
                  className={cn(
                    'flex min-w-0 flex-col border-b border-r border-trait px-6 py-8 lg:px-7',
                    plan.dark &&
                      'bg-nuit text-white dark:bg-white/[0.06] dark:ring-1 dark:ring-inset dark:ring-white/15',
                  )}
                >
                  <span className="surtitre text-[11px] opacity-60">
                    {t(`plans.${plan.key}.badge`)}
                  </span>
                  <h3 className="mt-3 font-titre text-[28px] leading-none">
                    {t(`plans.${plan.key}.title`)}
                  </h3>
                  <p className={cn('mt-2 min-h-[40px] text-[14px] leading-[1.45]', soft)}>
                    {t(`plans.${plan.key}.subtitle`)}
                  </p>

                  {perMonth != null ? (
                    <div className="mt-6">
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="font-titre text-[44px] leading-none">{fmt(perMonth)}</span>
                        <span className={cn('whitespace-nowrap text-sm', soft)}>{suffix}</span>
                      </div>
                      <p className={cn('mt-2 text-xs', soft)}>
                        {effectivePeriod === 'monthly'
                          ? t('billedMonthly')
                          : t('billedTotal', { total: fmt(total as number) })}
                      </p>
                      <p className={cn('mt-0.5 text-xs', soft)}>
                        {t('perDay', { amount: fmt(perDay as number) })}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-6">
                      <span className="font-titre text-[36px] leading-none">
                        {t('customPrice')}
                      </span>
                    </div>
                  )}

                  <Link
                    href={plan.href}
                    className={cn(
                      'mt-6 inline-flex h-11 items-center justify-center rounded-full px-5 text-[15px] font-medium transition-colors',
                      plan.dark
                        ? 'bg-white text-encre hover:bg-white/90'
                        : 'border border-encre/30 hover:bg-encre/5 dark:border-white/40 dark:hover:bg-white/10',
                    )}
                  >
                    {t(`plans.${plan.key}.${plan.cta}`)}
                  </Link>

                  <ul className="mt-6 flex flex-col gap-2.5">
                    {feats.map((f) => (
                      <li key={f} className="flex gap-2 text-[14px] leading-[1.4]">
                        <HugeiconsIcon
                          icon={Tick02Icon}
                          size={16}
                          strokeWidth={1.5}
                          className="mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span
                          className={
                            plan.dark ? 'text-white/85' : 'text-encre/80 dark:text-white/80'
                          }
                        >
                          {t(`plans.${plan.key}.features.${f}`)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-5 text-[13px] text-encre/60 dark:text-white/60">{t('priceNote')}</p>
      </div>
    </section>
  );
}

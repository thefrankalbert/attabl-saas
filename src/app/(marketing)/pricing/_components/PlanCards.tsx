'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { PAGE_CONTAINER } from '@/components/marketing/page/MarketingPage';
import { PlanPrice } from '@/components/marketing/PlanPrice';
import { PLAN_AMOUNTS } from '@/lib/billing/pricing';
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
  { key: 'starter', featCount: 6, cta: 'button', href: '/signup', dark: false },
  { key: 'pro', featCount: 11, cta: 'button', href: '/signup', dark: true },
  { key: 'business', featCount: 7, cta: 'primaryButton', href: '/signup', dark: false },
  { key: 'enterprise', featCount: 5, cta: 'button', href: '/contact', dark: false },
];

export function PlanCards({ effectivePeriod }: { effectivePeriod: BillingPeriod }) {
  const t = useTranslations('marketing.pricing');

  return (
    <section className="text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'pt-12 lg:pt-16')}>
        <h2 className="sr-only">{t('hero.eyebrow')}</h2>
        <div className="overflow-x-clip border-t border-trait">
          <div className="-mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const paid = plan.key !== 'enterprise';
              const perMonth = paid ? PLAN_AMOUNTS[plan.key as PaidKey][effectivePeriod] : null;
              const feats = Array.from({ length: plan.featCount }, (_, i) => `f${i + 1}`);
              const soft = plan.dark ? 'text-white/65' : 'text-encre/60 dark:text-white/60';

              return (
                <div
                  key={plan.key}
                  className={cn(
                    // subgrid: nom, texte, prix, bouton et liste sur les memes lignes d'une colonne a l'autre
                    'row-span-6 grid min-w-0 grid-rows-subgrid border-b border-r border-trait px-6 py-8 lg:px-7',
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
                  <p className={cn('mt-2 text-[14px] leading-[1.45]', soft)}>
                    {t(`plans.${plan.key}.subtitle`)}
                  </p>

                  <div className="mt-6">
                    <PlanPrice monthly={perMonth} />
                  </div>

                  <Link
                    href={plan.href}
                    className={cn(
                      'mt-6 inline-flex h-11 items-center justify-center rounded-full px-2 text-center text-[15px] font-medium leading-tight transition-colors',
                      plan.dark
                        ? 'bg-white text-encre hover:bg-white/90'
                        : 'border border-encre/30 hover:bg-encre/5 dark:border-white/40 dark:hover:bg-white/10',
                    )}
                  >
                    {t(`plans.${plan.key}.${plan.cta}`)}
                  </Link>

                  <ul className="mt-6 flex flex-col gap-2.5 self-start">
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

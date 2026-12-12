'use client';

import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { PAGE_CONTAINER, SectionHeading } from '@/components/marketing/page/MarketingPage';
import { PLAN_AMOUNTS, approxPricePerDay } from '@/lib/billing/pricing';
import { cn } from '@/lib/utils';

const ATTABL_POINTS = ['attablP1', 'attablP2', 'attablP3'] as const;
const RIVAL_POINTS = ['rivalP1', 'rivalP2', 'rivalP3'] as const;

export function CostPerDay() {
  const t = useTranslations('marketing.pricing.costPerDay');
  const locale = useLocale();
  const perDay = new Intl.NumberFormat(locale).format(approxPricePerDay(PLAN_AMOUNTS.pro.yearly));
  return (
    <section className="mt-16 border-y border-trait bg-gris text-encre lg:mt-24 dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <SectionHeading title={t('title', { perDay })} lead={t('body')} />
          <div>
            <div className="grid gap-10 sm:grid-cols-2 sm:gap-0">
              <div className="sm:pr-8">
                <p className="surtitre text-encre dark:text-white">{t('attablLabel')}</p>
                <p className="mt-3 font-titre text-[44px] leading-none">{perDay}</p>
                <p className="mt-2 text-[14px] text-encre/70 dark:text-white/70">
                  {t('attablSub')}
                </p>
                <ul className="mt-5 flex flex-col gap-2.5">
                  {ATTABL_POINTS.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 text-[15px]">
                      <HugeiconsIcon
                        icon={Tick02Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="mt-1 shrink-0 text-service"
                        aria-hidden="true"
                      />
                      {t(p)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="border-trait sm:border-l sm:pl-8">
                <p className="surtitre text-encre/60 dark:text-white/60">{t('rivalLabel')}</p>
                <p className="mt-3 font-titre text-[44px] leading-none text-encre/60 dark:text-white/60">
                  {t('rivalPrice')}
                </p>
                <p className="mt-2 text-[14px] text-encre/60 dark:text-white/60">{t('rivalSub')}</p>
                <ul className="mt-5 flex flex-col gap-2.5">
                  {RIVAL_POINTS.map((p) => (
                    <li
                      key={p}
                      className="flex items-start gap-2.5 text-[15px] text-encre/60 dark:text-white/60"
                    >
                      <HugeiconsIcon
                        icon={Cancel01Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="mt-1 shrink-0"
                        aria-hidden="true"
                      />
                      {t(p)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="mt-8 max-w-[60ch] text-[13px] leading-[1.5] text-encre/60 dark:text-white/60">
              {t('disclaimer', { perDay })}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

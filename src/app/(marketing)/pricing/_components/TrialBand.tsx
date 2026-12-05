'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { MUTED, PAGE_CONTAINER } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const FEATS = ['f1', 'f2', 'f3', 'f4'] as const;
const TRUST = ['t1', 't2', 't3'] as const;

export function TrialBand() {
  const t = useTranslations('marketing.pricing.essai');
  return (
    <section className="mt-16 border-y border-trait bg-gris text-encre lg:mt-24 dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-14 lg:py-20')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <div>
            <h2 className="font-titre text-[32px] leading-[1.05] tracking-[-0.015em] sm:text-[44px]">
              {t('title')}
            </h2>
            <p className={cn('mt-4 max-w-[46ch] text-[16px] leading-[1.6]', MUTED)}>{t('body')}</p>
          </div>
          <div>
            <ul className="grid gap-x-8 divide-y divide-trait border-y border-trait sm:grid-cols-2 sm:divide-y-0">
              {FEATS.map((f) => (
                <li
                  key={f}
                  className="flex items-center gap-3 py-4 text-[15px] font-medium sm:border-b sm:border-trait sm:[&:nth-last-child(-n+2)]:border-b-0"
                >
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    size={18}
                    strokeWidth={1.5}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  {t(f)}
                </li>
              ))}
            </ul>
            <ul className={cn('mt-5 flex flex-wrap gap-x-8 gap-y-2 text-[14px]', MUTED)}>
              {TRUST.map((tk) => (
                <li key={tk}>{t(tk)}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

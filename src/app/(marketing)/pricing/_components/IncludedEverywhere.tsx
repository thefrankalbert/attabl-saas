'use client';

import { useTranslations } from 'next-intl';
import { MUTED, PAGE_CONTAINER } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const CARDS = [
  { t: 'c1t', b: 'c1b' },
  { t: 'c2t', b: 'c2b' },
  { t: 'c3t', b: 'c3b' },
  { t: 'c4t', b: 'c4b' },
] as const;

export function IncludedEverywhere() {
  const t = useTranslations('marketing.pricing.included');
  return (
    <section className="text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <h2 className="max-w-[24ch] text-balance font-titre text-[32px] leading-[1.05] tracking-[-0.015em] sm:text-[44px]">
          {t('title')}
        </h2>
        <div className="mt-10 overflow-x-clip border-t border-trait">
          <div className="-mr-px grid sm:grid-cols-2 lg:grid-cols-4">
            {CARDS.map((c) => (
              <div key={c.t} className="border-b border-r border-trait py-6 pr-6 sm:px-6">
                <h3 className="text-[17px] font-medium">{t(c.t)}</h3>
                <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>{t(c.b)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

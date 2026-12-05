'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  CTA_LINK,
  MUTED,
  PAGE_CONTAINER,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const PROFILES = [
  { tag: 'p1tag', title: 'p1title', body: 'p1body', cta: 'p1cta', highlight: false },
  { tag: 'p2tag', title: 'p2title', body: 'p2body', cta: 'p2cta', highlight: true },
  { tag: 'p3tag', title: 'p3title', body: 'p3body', cta: 'p3cta', highlight: false },
] as const;

export function WhichPlan() {
  const t = useTranslations('marketing.pricing.whichPlan');
  return (
    <section className="border-y border-trait bg-gris text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <SectionHeading title={t('title')} lead={t('subtitle')} />
          <div className="divide-y divide-trait border-y border-trait">
            {PROFILES.map((p) => (
              <div
                key={p.tag}
                className={cn(
                  'grid gap-2 py-6 sm:grid-cols-[9rem_1fr] sm:gap-8',
                  p.highlight &&
                    'border-l-2 border-encre bg-white px-4 dark:border-white dark:bg-white/[0.06] sm:px-6',
                )}
              >
                <p
                  className={cn(
                    'surtitre',
                    p.highlight
                      ? 'font-semibold text-encre dark:text-white'
                      : 'text-encre/60 dark:text-white/60',
                  )}
                >
                  {t(p.tag)}
                </p>
                <div>
                  <h3 className="font-titre text-[24px] leading-[1.1]">{t(p.title)}</h3>
                  <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>{t(p.body)}</p>
                  <p className="mt-3 text-[15px] font-medium">{t(p.cta)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className={cn('mt-8 text-[15px]', MUTED)}>
          {t('help')}{' '}
          <Link href="/contact" className={cn(CTA_LINK, 'min-h-11 text-encre dark:text-white')}>
            {t('helpLink')}
          </Link>
        </p>
      </div>
    </section>
  );
}

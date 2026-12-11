'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { BrowserFrame } from '@/components/marketing/BrowserFrame';
import {
  CTA_LINK,
  CTA_PRIMARY,
  MUTED,
  PAGE_CONTAINER,
  PageIntro,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

type ReleaseType = 'new' | 'improvement' | 'fix';

const RELEASES: {
  id: string;
  v: string;
  date: string;
  type: ReleaseType;
  media?: { src: string; w: number; h: number };
}[] = [
  { id: 'r1', v: 'v2.8', date: '2026-07-14', type: 'new' },
  { id: 'r2', v: 'v2.7', date: '2026-06-30', type: 'improvement' },
  {
    id: 'r3',
    v: 'v2.6',
    date: '2026-06-16',
    type: 'new',
    media: { src: '/marketing/sc-reports-venues.png', w: 2400, h: 1616 },
  },
  { id: 'r4', v: 'v2.5', date: '2026-06-02', type: 'improvement' },
  {
    id: 'r5',
    v: 'v2.4',
    date: '2026-05-19',
    type: 'fix',
    media: { src: '/marketing/sc-kds.png', w: 2360, h: 1640 },
  },
  { id: 'r6', v: 'v2.3', date: '2026-05-05', type: 'new' },
  { id: 'r7', v: 'v2.2', date: '2026-04-21', type: 'new' },
  { id: 'r8', v: 'v2.1', date: '2026-04-07', type: 'improvement' },
  { id: 'r9', v: 'v2.0', date: '2026-03-24', type: 'new' },
];

const FILTERS = ['all', 'new', 'improvement', 'fix'] as const;
const ITEMS = ['i1', 'i2', 'i3'] as const;

export default function NouveautesPage() {
  const t = useTranslations('marketing.nouveautes');
  const locale = useLocale();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');

  // timeZone: 'UTC' keeps server/client rendering identical (no hydration drift, no off-by-one).
  const dateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    [locale],
  );
  const visible = filter === 'all' ? RELEASES : RELEASES.filter((r) => r.type === filter);

  return (
    <>
      <PageIntro eyebrow={t('eyebrow')} title={t('title')} lead={t('subtitle')}>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f}
              type="button"
              variant="ghost"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={cn(
                'h-11 rounded-full border px-5 text-[14px] font-medium transition-colors',
                filter === f
                  ? 'border-encre bg-encre text-white hover:bg-encre hover:text-white dark:border-white dark:bg-white dark:text-encre dark:hover:bg-white dark:hover:text-encre'
                  : 'border-trait bg-transparent text-encre/70 hover:bg-gris dark:text-white/70',
              )}
            >
              {t(`filters.${f}`)}
            </Button>
          ))}
        </div>
      </PageIntro>

      <section className={cn(PAGE_CONTAINER, 'py-8 lg:py-12')}>
        <ol className="divide-y divide-trait border-b border-trait">
          {visible.map((r) => (
            <li
              key={r.id}
              className="grid gap-5 py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-20"
            >
              <div className="self-start lg:sticky lg:top-24">
                <p className="surtitre text-encre/60 dark:text-white/60">
                  {dateFmt.format(new Date(r.date))}
                </p>
                <p className="mt-2 font-titre text-[40px] leading-none text-encre dark:text-white">
                  {r.v}
                </p>
                <p className="surtitre mt-3 text-encre/60 dark:text-white/60">
                  {t(`filters.${r.type}`)}
                </p>
              </div>
              <div className="min-w-0">
                <h2 className="text-balance font-titre text-[28px] leading-[1.1] tracking-[-0.01em] text-encre sm:text-[34px] dark:text-white">
                  {t(`releases.${r.id}.title`)}
                </h2>
                <p className={cn('mt-3 max-w-[60ch] text-[17px] leading-[1.6]', MUTED)}>
                  {t(`releases.${r.id}.body`)}
                </p>
                <ul className="mt-5 flex flex-col gap-2.5">
                  {ITEMS.map((it) => (
                    <li
                      key={it}
                      className="flex items-start gap-2.5 text-[15px] leading-[1.5] text-encre dark:text-white"
                    >
                      <HugeiconsIcon
                        icon={Tick02Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="mt-1 shrink-0 text-service"
                        aria-hidden="true"
                      />
                      {t(`releases.${r.id}.${it}`)}
                    </li>
                  ))}
                </ul>
                {r.media && (
                  <BrowserFrame className="mt-6 max-w-[560px]">
                    <Image
                      src={r.media.src}
                      alt={t(`releases.${r.id}.mediaAlt`)}
                      width={r.media.w}
                      height={r.media.h}
                      sizes="(max-width: 900px) 100vw, 560px"
                      className="block h-auto w-full"
                    />
                  </BrowserFrame>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-nuit text-white">
        <div
          className={cn(
            PAGE_CONTAINER,
            'grid gap-8 py-16 lg:grid-cols-[1fr_1.4fr] lg:gap-20 lg:py-24',
          )}
        >
          <h2 className="text-balance font-titre text-[34px] leading-[1.05] tracking-[-0.015em] sm:text-[48px]">
            {t('cta.title')}
          </h2>
          <div>
            <p className="max-w-[52ch] text-[17px] leading-[1.6] text-white/70">
              {t('cta.subtitle')}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-4">
              <Link
                href="/contact"
                className={cn(
                  CTA_PRIMARY,
                  'bg-white text-encre hover:bg-white/90 dark:hover:bg-white/90',
                )}
              >
                {t('cta.primary')}
              </Link>
              <Link href="/features" className={CTA_LINK}>
                {t('cta.secondary')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

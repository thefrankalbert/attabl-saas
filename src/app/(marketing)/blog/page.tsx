'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  CTA_PRIMARY,
  MUTED,
  PAGE_CONTAINER,
  PageIntro,
} from '@/components/marketing/page/MarketingPage';
import { ARTICLES, ARTICLE_DATE_FORMAT, type ArticleMeta } from './articles';

const ALL = '__all__';
const CATEGORIES = Array.from(new Set(ARTICLES.map((a) => a.category)));

function Meta({ article }: { article: ArticleMeta }) {
  const t = useTranslations('marketing.blog');
  const format = useFormatter();
  return (
    <p className="surtitre text-encre/60 dark:text-white/60">
      {t(`categories.${article.category}`)} /{' '}
      {format.dateTime(new Date(article.date), ARTICLE_DATE_FORMAT)} /{' '}
      {t('readTime', { minutes: article.minutes })}
    </p>
  );
}

export default function BlogPage() {
  const t = useTranslations('marketing.blog');
  const [cat, setCat] = useState(ALL);
  const list = cat === ALL ? ARTICLES : ARTICLES.filter((a) => a.category === cat);
  const featured = list[0];
  const rest = list.slice(1);

  return (
    <>
      <PageIntro eyebrow={t('eyebrow')} title={t('title')} lead={t('subtitle')}>
        <div className="flex flex-wrap gap-2">
          {[ALL, ...CATEGORIES].map((c) => (
            <Button
              key={c}
              type="button"
              variant="ghost"
              onClick={() => setCat(c)}
              aria-pressed={cat === c}
              className={cn(
                'h-11 rounded-full border px-5 text-[14px] font-medium transition-colors',
                cat === c
                  ? 'border-encre bg-encre text-white hover:bg-encre hover:text-white dark:border-white dark:bg-white dark:text-encre dark:hover:bg-white dark:hover:text-encre'
                  : 'border-trait bg-transparent text-encre/70 hover:bg-gris dark:text-white/70',
              )}
            >
              {c === ALL ? t('all') : t(`categories.${c}`)}
            </Button>
          ))}
        </div>
      </PageIntro>

      {featured && (
        <section className="border-b border-trait">
          <div className={cn(PAGE_CONTAINER, 'py-12 lg:py-16')}>
            <Link
              href={`/blog/${featured.slug}`}
              className="group grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-16"
            >
              <div className="min-w-0">
                <Meta article={featured} />
                <h2 className="mt-4 text-balance font-titre text-[34px] leading-[1.05] tracking-[-0.015em] text-encre underline-offset-8 group-hover:underline sm:text-[48px] dark:text-white">
                  {t(`articles.${featured.key}.title`)}
                </h2>
                <p className={cn('mt-4 max-w-[52ch] text-[17px] leading-[1.6]', MUTED)}>
                  {t(`articles.${featured.key}.excerpt`)}
                </p>
                <p className="mt-5 text-[14px] text-encre/60 dark:text-white/60">{t('author')}</p>
              </div>
              <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-trait bg-nuit">
                <Image
                  src="/marketing/screen-inventaire.png"
                  alt=""
                  fill
                  sizes="(max-width: 1024px) 100vw, 700px"
                  className="object-cover object-left-top"
                />
              </div>
            </Link>
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <section className={cn(PAGE_CONTAINER, 'py-12 lg:py-16')}>
          <ul className="divide-y divide-trait border-y border-trait">
            {rest.map((a) => (
              <li key={a.slug}>
                <Link
                  href={`/blog/${a.slug}`}
                  className="group grid gap-3 py-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-16"
                >
                  <div className="min-w-0">
                    <Meta article={a} />
                    <h3 className="mt-3 text-balance font-titre text-[26px] leading-[1.1] tracking-[-0.01em] text-encre underline-offset-4 group-hover:underline sm:text-[30px] dark:text-white">
                      {t(`articles.${a.key}.title`)}
                    </h3>
                  </div>
                  <p className={cn('max-w-[60ch] text-[16px] leading-[1.6] lg:pt-6', MUTED)}>
                    {t(`articles.${a.key}.excerpt`)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-gris">
        <div
          className={cn(
            PAGE_CONTAINER,
            'grid gap-6 py-16 lg:grid-cols-[1fr_1.4fr] lg:gap-20 lg:py-20',
          )}
        >
          <h2 className="text-balance font-titre text-[32px] leading-[1.05] tracking-[-0.015em] text-encre sm:text-[44px] dark:text-white">
            {t('cta.title')}
          </h2>
          <div>
            <p className={cn('max-w-[52ch] text-[17px] leading-[1.6]', MUTED)}>
              {t('cta.subtitle')}
            </p>
            <Link href="/signup" className={cn(CTA_PRIMARY, 'mt-6')}>
              {t('cta.button')}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

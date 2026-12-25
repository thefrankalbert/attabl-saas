import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon } from '@hugeicons/core-free-icons';
import {
  ARTICLES,
  ARTICLE_DATE_FORMAT,
  articlePublishedAt,
  type ArticleKey,
} from '@/app/(marketing)/blog/articles';
import { CTA_PRIMARY, MUTED } from '@/components/marketing/page/MarketingPage';
import { JsonLd } from '@/components/shared/JsonLd';
import { SITE_URL } from '@/lib/seo';
import { cn } from '@/lib/utils';

type Block =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'ul'; items: Record<string, { lead: string; text: string }> };

export async function BlogArticle({ articleKey }: { articleKey: ArticleKey }) {
  const [t, format] = await Promise.all([getTranslations('marketing.blog'), getFormatter()]);
  const meta = ARTICLES.find((a) => a.key === articleKey);
  if (!meta) return null;
  const blocks = Object.values(t.raw(`articles.${articleKey}.body`) as Record<string, Block>);

  const url = `${SITE_URL}/blog/${meta.slug}`;
  const title = t(`articles.${articleKey}.title`);
  const publisher = { '@type': 'Organization', name: 'ATTABL', url: SITE_URL };

  return (
    <article className="px-5 pb-20 pt-12 lg:px-8 lg:pb-28 lg:pt-16">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: title,
          datePublished: articlePublishedAt(meta),
          image: `${SITE_URL}/icons/icon-512.png`,
          mainEntityOfPage: url,
          author: publisher,
          publisher,
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { name: 'ATTABL', item: SITE_URL },
            { name: 'Blog', item: `${SITE_URL}/blog` },
            { name: title, item: url },
          ].map((entry, i) => ({ '@type': 'ListItem', position: i + 1, ...entry })),
        }}
      />
      <div className="mx-auto max-w-[68ch]">
        <Link
          href="/blog"
          className="inline-flex min-h-11 items-center gap-1 text-[14px] text-encre/70 transition-colors hover:text-encre dark:text-white/70 dark:hover:text-white"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          {t('back')}
        </Link>

        <header className="mb-10 mt-6 border-b border-trait pb-10">
          <p className="surtitre text-encre/60 dark:text-white/60">
            {t(`categories.${meta.category}`)} /{' '}
            {format.dateTime(new Date(meta.date), ARTICLE_DATE_FORMAT)} /{' '}
            {t('readTime', { minutes: meta.minutes })}
          </p>
          <h1 className="mt-4 text-balance font-titre text-[36px] leading-[1.05] tracking-[-0.015em] text-encre sm:text-[52px] dark:text-white">
            {t(`articles.${articleKey}.title`)}
          </h1>
        </header>

        <div className="text-[18px] leading-[1.7] text-encre/85 dark:text-white/85">
          {blocks.map((block, i) => {
            if (block.type === 'h2') {
              return (
                <h2
                  key={i}
                  className="mb-4 mt-12 text-balance font-titre text-[28px] leading-[1.1] tracking-[-0.01em] text-encre sm:text-[34px] dark:text-white"
                >
                  {block.text}
                </h2>
              );
            }
            if (block.type === 'ul') {
              return (
                <ul
                  key={i}
                  className="mb-6 list-disc space-y-3 pl-6 marker:text-encre/40 dark:marker:text-white/40"
                >
                  {Object.values(block.items).map((item) => (
                    <li key={item.lead}>
                      <strong className="font-semibold text-encre dark:text-white">
                        {item.lead}
                      </strong>{' '}
                      - {item.text}
                    </li>
                  ))}
                </ul>
              );
            }
            return (
              <p key={i} className="mb-6">
                {block.text}
              </p>
            );
          })}
        </div>

        <div className="mt-14 border-t border-trait pt-10">
          <p className={cn('mb-5 text-[16px] leading-[1.6]', MUTED)}>
            {t(`articles.${articleKey}.ctaLead`)}
          </p>
          <Link href="/signup" className={CTA_PRIMARY}>
            {t('cta.button')}
          </Link>
        </div>
      </div>
    </article>
  );
}

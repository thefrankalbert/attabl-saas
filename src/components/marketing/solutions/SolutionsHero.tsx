import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageIntro } from '@/components/marketing/page/MarketingPage';

const CHIPS = ['restaurant', 'hotel', 'qsr', 'bar'] as const;

export async function SolutionsHero() {
  const t = await getTranslations('marketing.solutions');
  return (
    <PageIntro
      eyebrow={t('eyebrow')}
      title={t('title')}
      lead={t('subtitle')}
      aside={
        <nav aria-label={t('eyebrow')}>
          <ol className="divide-y divide-trait border-y border-trait">
            {CHIPS.map((k, i) => (
              <li key={k}>
                <Link
                  href={`#ind-${k}`}
                  className="flex min-h-11 items-baseline gap-4 py-3 text-[16px] font-medium text-encre hover:underline hover:underline-offset-4 dark:text-white"
                >
                  <span className="surtitre w-6 text-encre/60 tabular-nums dark:text-white/60">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  {t(`industries.${k}.tag`)}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      }
    />
  );
}

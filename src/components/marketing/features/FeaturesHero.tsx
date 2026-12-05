import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageIntro } from '@/components/marketing/page/MarketingPage';
import { FEATURE_CATEGORIES } from './features.data';

export async function FeaturesHero() {
  const t = await getTranslations('marketing.features');
  return (
    <PageIntro
      eyebrow={t('eyebrow')}
      title={t('heroTitle')}
      lead={t('heroSubtitle')}
      aside={
        <nav aria-label={t('eyebrow')}>
          <ol className="divide-y divide-trait border-y border-trait">
            {FEATURE_CATEGORIES.map((c, i) => (
              <li key={c.id}>
                <Link
                  href={`#fcat-${c.id}`}
                  className="flex min-h-11 items-baseline gap-4 py-3 text-[16px] font-medium text-encre hover:underline hover:underline-offset-4 dark:text-white"
                >
                  <span className="surtitre w-6 text-encre/60 tabular-nums dark:text-white/60">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  {t(`categories.${c.id}.title`)}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      }
    >
      <div className="overflow-hidden rounded-xl border border-trait">
        <Image
          src="/marketing/sc-dashboard.png"
          alt={t('heroImageAlt')}
          width={2401}
          height={1617}
          priority
          sizes="(max-width: 1440px) 100vw, 1376px"
          className="block h-auto w-full"
        />
      </div>
    </PageIntro>
  );
}

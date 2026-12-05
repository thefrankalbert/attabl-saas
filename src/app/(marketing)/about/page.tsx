import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import {
  CTA_LINK,
  CTA_PRIMARY,
  MUTED,
  PAGE_CONTAINER,
  PageIntro,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.about');
  return {
    alternates: { canonical: '/about' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

export default async function AboutPage() {
  const t = await getTranslations('marketing.about');
  return (
    <>
      <PageIntro title={t('heading')} lead={t('intro')} />
      <section className="text-encre dark:text-white">
        <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
          <div className="divide-y divide-trait border-y border-trait">
            {[
              { title: t('visionTitle'), body: t('visionBody') },
              { title: t('techTitle'), body: t('techBody') },
            ].map((s) => (
              <div key={s.title} className="grid gap-4 py-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
                <h2 className="font-titre text-[32px] leading-[1.05] tracking-[-0.015em] sm:text-[44px]">
                  {s.title}
                </h2>
                <p className={cn('max-w-[60ch] text-[17px] leading-[1.6]', MUTED)}>{s.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link href="/contact" className={CTA_PRIMARY}>
              {t('contactButton')}
            </Link>
            <Link href="/pricing" className={cn(CTA_LINK, 'min-h-11')}>
              {t('pricingButton')}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { CTA_LINK, PAGE_CONTAINER } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

export async function SolutionsCta() {
  const t = await getTranslations('marketing.solutions.cta');
  return (
    <section className="bg-nuit text-white">
      <div className={cn(PAGE_CONTAINER, 'py-20 lg:py-28')}>
        <h2 className="max-w-[20ch] text-balance font-titre text-[36px] leading-[1.05] tracking-[-0.015em] sm:text-[52px]">
          {t('title')}
        </h2>
        <p className="mt-4 max-w-[48ch] text-[17px] text-white/70">{t('subtitle')}</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4">
          <Link
            href="/signup"
            className="inline-flex h-11 items-center rounded-full bg-white px-6 text-[15px] font-medium text-encre hover:bg-white/90"
          >
            {t('primary')}
          </Link>
          <Link href="/pricing" className={CTA_LINK}>
            {t('secondary')}
          </Link>
        </div>
      </div>
    </section>
  );
}

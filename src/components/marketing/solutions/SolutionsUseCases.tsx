import { Coffee01Icon, Hotel01Icon, RestaurantIcon } from '@hugeicons/core-free-icons';
import { getTranslations } from 'next-intl/server';
import {
  MUTED,
  MarketingIconTile,
  PAGE_CONTAINER,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const CARDS = [
  { key: 'restaurant', icon: RestaurantIcon },
  { key: 'hotel', icon: Hotel01Icon },
  { key: 'bar', icon: Coffee01Icon },
] as const;

export async function SolutionsUseCases() {
  const t = await getTranslations('marketing.solutions.useCases');
  return (
    <section className="border-b border-trait text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <SectionHeading title={t('title')} lead={t('subtitle')} />
          <div className="divide-y divide-trait border-y border-trait">
            {CARDS.map(({ key, icon }) => (
              <div key={key} className="flex gap-4 py-6">
                <MarketingIconTile icon={icon} />
                <div className="min-w-0">
                  <p className="surtitre text-encre/60 dark:text-white/60">
                    {t(`cards.${key}.tag`)}
                  </p>
                  <h3 className="mt-1 font-titre text-[24px] leading-[1.1]">
                    {t(`cards.${key}.title`)}
                  </h3>
                  <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>
                    {t(`cards.${key}.body`)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

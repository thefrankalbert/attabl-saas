import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import {
  CTA_LINK,
  MUTED,
  MarketingIconTile,
  PAGE_CONTAINER,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';
import type { FeatureCategory as FeatureCategoryType } from './features.data';

export async function FeatureCategory({
  index,
  category,
}: {
  index: number;
  category: FeatureCategoryType;
}) {
  const t = await getTranslations(`marketing.features.categories.${category.id}`);
  const num = String(index + 1).padStart(2, '0');
  const alt = index % 2 === 1;

  return (
    <section
      id={`fcat-${category.id}`}
      className={cn(
        'scroll-mt-[70px] border-b border-trait text-encre dark:text-white',
        alt && 'bg-gris',
      )}
    >
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <div>
            <SectionHeading eyebrow={num} title={t('title')} lead={t('desc')} />
            <Link href="/pricing" className={cn(CTA_LINK, 'mt-5')}>
              {t('offer')}
            </Link>
          </div>
          <ul className="divide-y divide-trait border-y border-trait">
            {category.items.map(({ k, icon }) => (
              <li key={k} className="flex gap-4 py-5">
                <MarketingIconTile icon={icon} />
                <div className="min-w-0">
                  <h3 className="text-[17px] font-medium">{t(`items.${k}.title`)}</h3>
                  <p className={cn('mt-1 text-[15px] leading-[1.55]', MUTED)}>
                    {t(`items.${k}.desc`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {category.media && (
          <div className="mt-12 overflow-hidden rounded-xl border border-trait">
            <Image
              src={category.media.src}
              alt={t('mediaAlt')}
              width={category.media.w}
              height={category.media.h}
              sizes="(max-width: 1440px) 100vw, 1376px"
              className="block max-h-[480px] w-full object-cover object-left-top"
            />
          </div>
        )}
      </div>
    </section>
  );
}

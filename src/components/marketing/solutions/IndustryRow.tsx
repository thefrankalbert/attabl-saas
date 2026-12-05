import Image from 'next/image';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { getTranslations } from 'next-intl/server';
import {
  CTA_LINK,
  CTA_PRIMARY,
  MUTED,
  PAGE_CONTAINER,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const POINTS = ['p1', 'p2', 'p3', 'p4'] as const;

export type IndustryKey = 'restaurant' | 'hotel' | 'qsr' | 'bar';

export async function IndustryRow({
  index,
  keyName,
  offer,
  media,
  reverse,
}: {
  index: number;
  keyName: IndustryKey;
  offer: string;
  media: { src: string; w: number; h: number };
  reverse: boolean;
}) {
  const t = await getTranslations('marketing.solutions');
  const ti = await getTranslations(`marketing.solutions.industries.${keyName}`);
  const num = String(index + 1).padStart(2, '0');

  return (
    <section
      id={`ind-${keyName}`}
      className={cn(
        'scroll-mt-[70px] border-b border-trait text-encre dark:text-white',
        reverse && 'bg-gris',
      )}
    >
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-20">
          <div
            className={cn(
              'overflow-hidden rounded-xl border border-trait',
              reverse ? 'lg:order-1' : 'lg:order-2',
            )}
          >
            <Image
              src={media.src}
              alt={`${ti('mediaLabel')} Attabl`}
              width={media.w}
              height={media.h}
              sizes="(max-width: 1024px) 100vw, 640px"
              className="block h-auto w-full"
            />
          </div>

          <div className={cn('min-w-0', reverse ? 'lg:order-2' : 'lg:order-1')}>
            <SectionHeading
              eyebrow={`${num} - ${ti('tag')}`}
              title={ti('title')}
              lead={ti('lead')}
            />
            <ul className="mt-6 divide-y divide-trait border-y border-trait">
              {POINTS.map((p) => (
                <li key={p} className="flex items-center gap-3 py-3 text-[15px]">
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    size={18}
                    strokeWidth={1.5}
                    className="shrink-0 text-service"
                    aria-hidden="true"
                  />
                  {ti(`points.${p}`)}
                </li>
              ))}
            </ul>
            <div className="mt-6 max-w-[52ch]">
              <p className="surtitre text-encre/60 dark:text-white/60">
                {t('recommended')} : {offer}
              </p>
              <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>{ti('offerWhy')}</p>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3">
              <Link href="/pricing" className={CTA_PRIMARY}>
                {t('viewOffer', { offer })}
              </Link>
              <Link href="/features" className={cn(CTA_LINK, 'min-h-11')}>
                {t('exploreFeatures')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Archive01Icon,
  BarcodeScanIcon,
  BluetoothIcon,
  CheckmarkBadge01Icon,
  CreditCardIcon,
  FileRemoveIcon,
  PrinterIcon,
  SmartPhone01Icon,
  Tablet01Icon,
  Tick02Icon,
  WifiOff01Icon,
} from '@hugeicons/core-free-icons';
import { getTranslations } from 'next-intl/server';
import {
  CTA_LINK,
  MUTED,
  MarketingIconTile,
  PAGE_CONTAINER,
  PageIntro,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

export const revalidate = 3600; // ISR

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.materiel');
  return {
    alternates: { canonical: '/materiel' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

const DEVICES = [
  { key: 'phone', icon: SmartPhone01Icon },
  { key: 'tablet', icon: Tablet01Icon },
  { key: 'printer', icon: PrinterIcon },
  { key: 'drawer', icon: Archive01Icon },
  { key: 'terminal', icon: CreditCardIcon },
  { key: 'scanner', icon: BarcodeScanIcon },
] as const;

const KITS = [
  { key: 'counter', items: ['i1', 'i2', 'i3'], featured: false },
  { key: 'room', items: ['i1', 'i2', 'i3', 'i4'], featured: true },
  { key: 'hotel', items: ['i1', 'i2', 'i3', 'i4'], featured: false },
] as const;

const REASSURE = [
  { key: 'wireless', icon: BluetoothIcon },
  { key: 'brands', icon: CheckmarkBadge01Icon },
  { key: 'nocontract', icon: FileRemoveIcon },
  { key: 'offline', icon: WifiOff01Icon },
] as const;

export default async function MaterielPage() {
  const t = await getTranslations('marketing.materiel');
  return (
    <>
      <PageIntro eyebrow={t('eyebrow')} title={t('title')} lead={t('subtitle')} />

      {/* Devices */}
      <section className="text-encre dark:text-white">
        <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
          <h2 className="sr-only">{t('eyebrow')}</h2>
          <ul className="divide-y divide-trait border-y border-trait">
            {DEVICES.map(({ key, icon }) => (
              <li
                key={key}
                className="grid gap-x-10 gap-y-2 py-7 md:grid-cols-[minmax(0,1fr)_1.6fr] lg:grid-cols-[minmax(0,1fr)_1.8fr]"
              >
                <div className="flex items-center gap-4">
                  <MarketingIconTile icon={icon} />
                  <h3 className="font-titre text-[24px] leading-[1.1]">
                    {t(`devices.${key}.title`)}
                  </h3>
                </div>
                <p className={cn('text-[16px] leading-[1.6]', MUTED)}>{t(`devices.${key}.body`)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Kits */}
      <section className="border-y border-trait bg-gris text-encre dark:text-white">
        <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
          <SectionHeading title={t('kits.title')} lead={t('kits.subtitle')} />
          <div className="mt-12 grid gap-6 lg:grid-cols-3 lg:gap-0">
            {KITS.map(({ key, items, featured }) => (
              <div
                key={key}
                className={cn(
                  'p-6 lg:p-8',
                  featured
                    ? 'border-2 border-encre dark:border-white'
                    : 'border border-trait lg:border-y-0 lg:border-r-0 lg:first:border-l-0 lg:last:border-r',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="surtitre text-encre/60 dark:text-white/60">
                    {t(`kits.items.${key}.place`)}
                  </p>
                  {featured && (
                    <span className="surtitre rounded-full bg-encre px-2.5 py-1 text-[11px] text-white dark:bg-white dark:text-encre">
                      {t('kits.recommended')}
                    </span>
                  )}
                </div>
                <h3 className="mt-3 font-titre text-[28px] leading-none">
                  {t(`kits.items.${key}.name`)}
                </h3>
                <p className={cn('mt-2 text-[15px] leading-[1.5]', MUTED)}>
                  {t(`kits.items.${key}.for`)}
                </p>
                <ul className="mt-5 divide-y divide-trait border-y border-trait">
                  {items.map((it) => (
                    <li key={it} className="flex items-start gap-2.5 py-3">
                      <HugeiconsIcon
                        icon={Tick02Icon}
                        size={18}
                        strokeWidth={1.5}
                        className="mt-0.5 shrink-0 text-service"
                        aria-hidden="true"
                      />
                      <span className="text-[15px]">{t(`kits.items.${key}.${it}`)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Reassurance */}
      <section className="text-encre dark:text-white">
        <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
          <ul className="grid gap-x-16 md:grid-cols-2">
            {REASSURE.map(({ key, icon }) => (
              <li key={key} className="border-t border-trait py-7">
                <h3 className="flex items-center gap-3 text-[18px] font-medium">
                  <HugeiconsIcon icon={icon} size={22} strokeWidth={1.5} aria-hidden="true" />
                  {t(`reassure.${key}.title`)}
                </h3>
                <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>
                  {t(`reassure.${key}.body`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-nuit text-white">
        <div className={cn(PAGE_CONTAINER, 'py-20 lg:py-28')}>
          <h2 className="max-w-[20ch] text-balance font-titre text-[36px] leading-[1.05] tracking-[-0.015em] sm:text-[52px]">
            {t('cta.title')}
          </h2>
          <p className="mt-4 max-w-[48ch] text-[17px] text-white/70">{t('cta.subtitle')}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link
              href="/contact"
              className="inline-flex h-11 items-center rounded-full bg-white px-6 text-[15px] font-medium text-encre hover:bg-white/90"
            >
              {t('cta.primary')}
            </Link>
            <Link href="/pricing" className={cn(CTA_LINK, 'min-h-11')}>
              {t('cta.secondary')}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

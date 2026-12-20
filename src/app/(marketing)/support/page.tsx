import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  Clock01Icon,
  Invoice01Icon,
  Location01Icon,
  Mail01Icon,
  Package01Icon,
  Rocket01Icon,
  Search01Icon,
  Tick02Icon,
  UserGroupIcon,
  WhatsappIcon,
  WifiOff01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  BURKINA_PHONE_DIGITS,
  BURKINA_PHONE_DISPLAY,
  WHATSAPP_LINK,
} from '@/components/marketing/home/whatsapp';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  CTA_LINK,
  CTA_PRIMARY,
  MarketingIconTile,
  MUTED,
  PAGE_CONTAINER,
  PageIntro,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

export const revalidate = 3600; // ISR

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.support');
  return {
    alternates: { canonical: '/support' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

// Chaque carte mene a la reponse la plus proche sur cette page. "Stock" mene
// au guide stock et recettes (g4).
const CATEGORIES: ReadonlyArray<{ key: string; Icon: IconSvgElement; href: string }> = [
  { key: 'start', Icon: Rocket01Icon, href: '#guides' },
  { key: 'pos', Icon: Invoice01Icon, href: '#faq-q3' },
  { key: 'stock', Icon: Package01Icon, href: '#guide-g4' },
  { key: 'billing', Icon: Wallet01Icon, href: '#faq-q4' },
  { key: 'team', Icon: UserGroupIcon, href: '#faq-q5' },
  { key: 'network', Icon: WifiOff01Icon, href: '#faq-q2' },
];

const FAQ_KEYS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'] as const;
const GUIDES = ['g1', 'g2', 'g3', 'g4'] as const;
const PERKS = ['p1', 'p2', 'p3'] as const;

// `whitespace-normal`: un libelle trop long passe a la ligne au lieu de deborder.
const CONTACT_BUTTON =
  'h-auto min-h-11 whitespace-normal rounded-full px-5 text-center text-[15px]';
const CONTACT_PRIMARY = cn(CTA_PRIMARY, CONTACT_BUTTON, 'hover:bg-black dark:hover:bg-white/90');
const CONTACT_OUTLINE = cn(
  CONTACT_BUTTON,
  'border-encre/30 text-encre hover:bg-encre/5 hover:text-encre dark:border-white/40 dark:text-white dark:hover:bg-white/10 dark:hover:text-white',
);

export default async function SupportPage() {
  const t = await getTranslations('marketing.support');

  // Static FAQ structured data (built from i18n, not user content) for rich results.
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_KEYS.map((k) => ({
      '@type': 'Question',
      name: t(`faq.items.${k}.q`),
      acceptedAnswer: { '@type': 'Answer', text: t(`faq.items.${k}.a`) },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        // Static, app-controlled data - safe to inline (not user-generated).
        // Escape "<" so no string could ever break out of the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, '\\u003c') }}
      />
      <PageIntro eyebrow={t('eyebrow')} title={t('title')} lead={t('subtitle')}>
        <form action="/recherche" className="flex max-w-[560px] gap-2">
          <div className="relative min-w-0 flex-1">
            <HugeiconsIcon
              icon={Search01Icon}
              size={18}
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-encre/60 dark:text-white/60"
              aria-hidden="true"
            />
            <Input
              type="search"
              name="q"
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchLabel')}
              className="h-11 rounded-full border-trait bg-transparent pl-11 text-base focus-visible:ring-0 md:text-sm"
            />
          </div>
          <Button
            type="submit"
            className={cn(CTA_PRIMARY, 'hover:bg-black dark:hover:bg-white/90')}
          >
            {t('searchButton')}
          </Button>
        </form>
      </PageIntro>

      <section className={cn(PAGE_CONTAINER, 'py-12 lg:py-20')}>
        <ul className="divide-y divide-trait border-y border-trait">
          {CATEGORIES.map(({ key, Icon, href }) => (
            <li key={key}>
              <a
                href={href}
                className="grid min-h-11 gap-x-10 gap-y-1 py-6 text-encre transition-colors hover:bg-gris md:grid-cols-[minmax(0,1fr)_1.6fr] dark:text-white"
              >
                <span className="flex items-center gap-4">
                  <MarketingIconTile icon={Icon} />
                  <span className="font-titre text-[22px] leading-[1.15]">
                    {t(`categories.${key}.title`)}
                  </span>
                </span>
                <span className={cn('block text-[15px] leading-[1.55]', MUTED)}>
                  {t(`categories.${key}.body`)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-gris">
        <div
          className={cn(
            PAGE_CONTAINER,
            'grid gap-10 py-16 lg:grid-cols-[1fr_1.4fr] lg:gap-20 lg:py-24',
          )}
        >
          <div>
            <SectionHeading title={t('faq.title')} lead={t('faq.subtitle')} />
            <Link href="/contact" className={cn(CTA_LINK, 'mt-4')}>
              {t('faq.cta')}
            </Link>
          </div>
          <Accordion
            type="single"
            collapsible
            className="divide-y divide-trait border-y border-trait"
          >
            {FAQ_KEYS.map((k, i) => (
              <AccordionItem
                key={k}
                value={`item-${i}`}
                id={`faq-${k}`}
                className="scroll-mt-24 border-b-0"
              >
                <AccordionTrigger className="min-h-11 py-5 text-left text-[18px] font-medium text-encre hover:no-underline dark:text-white">
                  {t(`faq.items.${k}.q`)}
                </AccordionTrigger>
                <AccordionContent className={cn('pb-5 text-[16px] leading-[1.6]', MUTED)}>
                  {t(`faq.items.${k}.a`)}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section id="guides" className={cn(PAGE_CONTAINER, 'scroll-mt-24 py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <SectionHeading title={t('guides.title')} lead={t('guides.subtitle')} />
          <div>
            <ol className="divide-y divide-trait border-y border-trait">
              {GUIDES.map((g, i) => (
                <li key={g} className="grid grid-cols-[2.5rem_1fr] gap-4 py-6">
                  <span id={`guide-${g}`} className="sr-only scroll-mt-24" />
                  <span
                    aria-hidden="true"
                    className="font-titre text-[32px] leading-none text-encre/40 dark:text-white/40"
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="surtitre text-encre/60 dark:text-white/60">
                      <span className="sr-only">{t('guides.stepLabel', { n: i + 1 })} </span>
                      {t(`guides.items.${g}.time`)}
                    </p>
                    <h3 className="mt-1 text-[18px] font-medium text-encre dark:text-white">
                      {t(`guides.items.${g}.title`)}
                    </h3>
                    <p className={cn('mt-1.5 text-[15px] leading-[1.6]', MUTED)}>
                      {t(`guides.items.${g}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <ul className="mt-6 flex flex-wrap gap-x-7 gap-y-2">
              {PERKS.map((p) => (
                <li
                  key={p}
                  className="inline-flex items-center gap-2 text-[15px] text-encre dark:text-white"
                >
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="text-service"
                    aria-hidden="true"
                  />
                  {t(`guides.perks.${p}`)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="contact" className="scroll-mt-24 border-t border-trait bg-gris">
        <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
          <SectionHeading
            title={t('contact.title')}
            lead={
              <span className="inline-flex items-center gap-2">
                <HugeiconsIcon icon={Clock01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
                {t('contact.hours')}
              </span>
            }
          />
          <div className="mt-10 grid divide-y divide-trait border-y border-trait lg:grid-cols-[1.4fr_1fr_1fr] lg:divide-x lg:divide-y-0">
            <div className="py-7 text-encre lg:pr-8 dark:text-white">
              <HugeiconsIcon icon={WhatsappIcon} size={22} strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 font-titre text-[22px] leading-[1.15]">
                {t('contact.whatsapp.title')}
              </p>
              <p className={cn('mt-1.5 text-[15px] leading-[1.5]', MUTED)}>
                {t('contact.whatsapp.body')}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild className={CONTACT_PRIMARY}>
                  <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">
                    {t('contact.whatsapp.cta')}
                  </a>
                </Button>
                <Button asChild variant="outline" className={CONTACT_OUTLINE}>
                  <a href={`tel:+${BURKINA_PHONE_DIGITS}`}>
                    {t('contact.whatsapp.call', { phone: BURKINA_PHONE_DISPLAY })}
                  </a>
                </Button>
              </div>
            </div>
            <div className="py-7 text-encre lg:px-8 dark:text-white">
              <HugeiconsIcon icon={Mail01Icon} size={22} strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 font-titre text-[22px] leading-[1.15]">
                {t('contact.email.title')}
              </p>
              <p className={cn('mt-1.5 text-[15px] leading-[1.5]', MUTED)}>support@attabl.com</p>
              <Button asChild variant="outline" className={cn(CONTACT_OUTLINE, 'mt-4')}>
                <a href="mailto:support@attabl.com">{t('contact.email.cta')}</a>
              </Button>
            </div>
            <div className="py-7 text-encre lg:px-8 dark:text-white">
              <HugeiconsIcon icon={Location01Icon} size={22} strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 font-titre text-[22px] leading-[1.15]">
                {t('contact.cities.title')}
              </p>
              <p className={cn('mt-1.5 text-[15px] leading-[1.5]', MUTED)}>
                {t('contact.cities.body')}
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

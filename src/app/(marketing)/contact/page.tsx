import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Mail01Icon, WhatsappIcon } from '@hugeicons/core-free-icons';
import { Accordion, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { FaqAnswer } from '@/components/marketing/page/FaqAnswer';
import {
  BURKINA_PHONE_DIGITS,
  BURKINA_PHONE_DISPLAY,
  WHATSAPP_LINK,
} from '@/components/marketing/home/whatsapp';
import {
  CTA_LINK,
  MUTED,
  PAGE_CONTAINER,
  PageIntro,
  SectionHeading,
} from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';
import { NAP_ADDRESS } from '@/lib/seo';
import { ContactForm } from './ContactForm';

const CITY_KEYS = ['yaounde', 'ouaga', 'ndjamena'] as const;
const FAQ_KEYS = ['q1', 'q2', 'q3'] as const;

const CANAL = 'flex items-start gap-3 py-5 text-encre dark:text-white';

export default function ContactPage() {
  const t = useTranslations('contact');

  return (
    <>
      <PageIntro eyebrow={t('eyebrow')} title={t('heroTitle')} lead={t('heroSubtitle')} />

      <section className={cn(PAGE_CONTAINER, 'py-12 lg:py-20')}>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-20">
          <ContactForm />

          <aside className="min-w-0 divide-y divide-trait border-y border-trait self-start">
            <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className={CANAL}>
              <HugeiconsIcon
                icon={WhatsappIcon}
                size={20}
                strokeWidth={1.5}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                <span className="block text-[16px] font-medium">{t('chWhatsapp')}</span>
                <span className={cn('mt-0.5 block text-[14px] leading-[1.5]', MUTED)}>
                  {t('chWhatsappDesc')}
                </span>
              </span>
            </a>
            <a href="mailto:contact@attabl.com" className={CANAL}>
              <HugeiconsIcon
                icon={Mail01Icon}
                size={20}
                strokeWidth={1.5}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                <span className="block text-[16px] font-medium">{t('chEmail')}</span>
                <span className={cn('mt-0.5 block text-[14px]', MUTED)}>contact@attabl.com</span>
              </span>
            </a>
            <div className="py-5">
              <p className="surtitre text-encre/60 dark:text-white/60">{t('chOffices')}</p>
              <h2 className="mt-3 font-titre text-[22px] leading-[1.15] text-encre dark:text-white">
                {t('citiesTitle')}
              </h2>
              <p className={cn('mt-1 text-[14px] leading-[1.5]', MUTED)}>{t('citiesSubtitle')}</p>
              <ul className="mt-4 divide-y divide-trait border-t border-trait">
                {CITY_KEYS.map((c) => (
                  <li key={c} className="py-3">
                    <span className="block text-[15px] font-medium text-encre dark:text-white">
                      {t(`cities.${c}.name`)}{' '}
                      <span className="font-normal text-encre/60 dark:text-white/60">
                        - {t(`cities.${c}.country`)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <a
                href={`tel:+${BURKINA_PHONE_DIGITS}`}
                className="mt-4 block text-[15px] font-medium text-encre dark:text-white"
              >
                {t('supportPhone', { phone: BURKINA_PHONE_DISPLAY })}
              </a>
              <address className={cn('mt-1 text-[14px] not-italic leading-[1.5]', MUTED)}>
                ATTABL, {NAP_ADDRESS}
              </address>
            </div>
            <div className="py-5">
              <p className="text-[16px] font-medium text-encre dark:text-white">
                {t('chDemoTitle')}
              </p>
              <p className={cn('mb-3 mt-1 text-[14px] leading-[1.5]', MUTED)}>{t('chDemoSub')}</p>
              <Link href="/signup" className={CTA_LINK}>
                {t('chDemoCta')}
              </Link>
            </div>
          </aside>
        </div>
      </section>

      <section className="bg-gris">
        <div
          className={cn(
            PAGE_CONTAINER,
            'grid gap-10 py-16 lg:grid-cols-[1fr_1.4fr] lg:gap-20 lg:py-24',
          )}
        >
          <SectionHeading title={t('faqTitle')} />
          <Accordion
            type="single"
            collapsible
            className="divide-y divide-trait border-y border-trait"
          >
            {FAQ_KEYS.map((k) => (
              <AccordionItem key={k} value={k} className="border-b-0">
                <AccordionTrigger className="min-h-11 py-5 text-left text-[18px] font-medium text-encre hover:no-underline dark:text-white">
                  {t(`faq.${k}.q`)}
                </AccordionTrigger>
                <FaqAnswer className={cn('pb-5 text-[16px] leading-[1.6]', MUTED)}>
                  {t(`faq.${k}.a`)}
                </FaqAnswer>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>
    </>
  );
}

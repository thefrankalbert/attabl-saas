'use client';

import { useTranslations } from 'next-intl';
import { Accordion, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { FaqAnswer } from '@/components/marketing/page/FaqAnswer';
import { PAGE_CONTAINER, SectionHeading } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';
import { FAQ_KEYS } from '../pricing-data';

export function FaqSection() {
  const t = useTranslations('marketing.pricing');

  return (
    <section className="text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <SectionHeading title={t('faq.title')} />
          <Accordion
            type="single"
            collapsible
            className="divide-y divide-trait border-y border-trait"
          >
            {FAQ_KEYS.map((k) => (
              <AccordionItem key={k} value={k} className="border-b-0">
                <AccordionTrigger className="py-5 text-left text-[18px] font-medium hover:no-underline">
                  {t(`faq.items.${k}.question`)}
                </AccordionTrigger>
                <FaqAnswer className="pb-5 text-[16px] leading-[1.6] text-encre/70 dark:text-white/70">
                  {t(`faq.items.${k}.answer`)}
                </FaqAnswer>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
}

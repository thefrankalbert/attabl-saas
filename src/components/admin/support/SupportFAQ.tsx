'use client';

import { useTranslations } from 'next-intl';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { useSupportTermParams } from './use-support-term-params';

export function SupportFAQ() {
  const t = useTranslations('adminSupport');
  const terms = useSupportTermParams();
  const ids = Object.keys(t.raw('faq') as Record<string, unknown>);

  return (
    <Accordion type="single" collapsible>
      {ids.map((id) => (
        <AccordionItem key={id} value={id}>
          <AccordionTrigger className="text-left text-sm font-medium text-app-text hover:no-underline">
            {t(`faq.${id}.q`, terms)}
          </AccordionTrigger>
          <AccordionContent className="text-sm leading-relaxed text-app-text-secondary">
            {t(`faq.${id}.a`, terms)}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

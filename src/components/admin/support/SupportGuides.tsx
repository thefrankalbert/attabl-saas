'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { useSupportTermParams } from './use-support-term-params';

/** Un guide par tache courante, et la page de l'application ou la faire. */
const GUIDES = [
  { id: 'menu', path: '/menus' },
  { id: 'orders', path: '/kitchen' },
  { id: 'pos', path: '/pos' },
  { id: 'qr', path: '/qr-codes' },
  { id: 'stock', path: '/inventory' },
  { id: 'team', path: '/users' },
  { id: 'reports', path: '/reports' },
  { id: 'subscription', path: '/subscription' },
] as const;

export function SupportGuides({ basePath }: { basePath: string }) {
  const t = useTranslations('adminSupport');
  const terms = useSupportTermParams();

  return (
    <Accordion type="single" collapsible>
      {GUIDES.map(({ id, path }) => {
        const stepKeys = Object.keys(t.raw(`guides.${id}.steps`) as Record<string, string>);
        return (
          <AccordionItem key={id} value={id}>
            <AccordionTrigger className="text-left text-sm font-medium text-app-text hover:no-underline">
              {t(`guides.${id}.title`, terms)}
            </AccordionTrigger>
            <AccordionContent>
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-app-text-secondary marker:text-app-text-muted">
                {stepKeys.map((stepKey) => (
                  <li key={stepKey}>{t(`guides.${id}.steps.${stepKey}`, terms)}</li>
                ))}
              </ol>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <Link href={`${basePath}${path}`} prefetch={false}>
                  {t('openPage', { ...terms, page: t(`guides.${id}.page`, terms) })}
                </Link>
              </Button>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}

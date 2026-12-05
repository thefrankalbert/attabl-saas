import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { HideInApp } from '@/components/marketing/HideInApp';
import {
  LEGAL_LINK,
  LegalBody,
  LegalDocument,
  LegalSection,
} from '@/components/marketing/page/LegalDocument';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.legal');
  return {
    alternates: { canonical: '/legal' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

const SECTIONS = Array.from({ length: 10 }, (_, i) => i + 1);

export default async function LegalPage() {
  const t = await getTranslations('marketing.legal');
  const body = (n: number): ReactNode => {
    if (n === 3) {
      return (
        <>
          {t('section3Body')}{' '}
          <HideInApp inApp={t('section3Link')}>
            <Link href="/pricing" className={LEGAL_LINK}>
              {t('section3Link')}
            </Link>
          </HideInApp>
          {t('section3BodyCont')}
        </>
      );
    }
    if (n === 7) {
      return (
        <>
          {t('section7Body')}{' '}
          <a href="mailto:contact@attabl.com" className={LEGAL_LINK}>
            contact@attabl.com
          </a>
          .
        </>
      );
    }
    return t(`section${n}Body`);
  };
  return (
    <LegalDocument
      heading={t('heading')}
      lastUpdate={t('lastUpdate')}
      sections={SECTIONS.map((n) => ({ id: `section-${n}`, title: t(`section${n}Title`) }))}
    >
      {SECTIONS.map((n) => (
        <LegalSection key={n} id={`section-${n}`} title={t(`section${n}Title`)}>
          <LegalBody className={n === 8 || n === 9 ? 'whitespace-pre-line' : undefined}>
            {body(n)}
          </LegalBody>
        </LegalSection>
      ))}
    </LegalDocument>
  );
}

import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/shared/JsonLd';
import { faqLd } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('contact');
  return {
    alternates: { canonical: '/contact' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

export default async function ContactLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('contact');
  return (
    <>
      <JsonLd
        data={faqLd(
          (['q1', 'q2', 'q3'] as const).map((k) => ({
            question: t(`faq.${k}.q`),
            answer: t(`faq.${k}.a`),
          })),
        )}
      />
      {children}
    </>
  );
}

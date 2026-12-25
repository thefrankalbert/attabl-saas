import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/shared/JsonLd';
import { PLAN_AMOUNTS } from '@/lib/billing/pricing';
import { faqLd, SITE_URL } from '@/lib/seo';
import { FAQ_KEYS } from './pricing-data';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.pricing');
  return {
    alternates: { canonical: '/pricing' },
    title: t('metaTitle'),
    description: t('metaDescription'),
  };
}

export default async function PricingLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('marketing.pricing');
  // Tarifs mensuels hors taxes, lus dans la source unique des prix.
  const softwareLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'ATTABL',
    url: `${SITE_URL}/pricing`,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    offers: (['starter', 'pro', 'business'] as const).map((plan) => ({
      '@type': 'Offer',
      name: t(`plans.${plan}.title`),
      price: PLAN_AMOUNTS[plan].monthly,
      priceCurrency: 'XOF',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: PLAN_AMOUNTS[plan].monthly,
        priceCurrency: 'XOF',
        unitCode: 'MON',
        valueAddedTaxIncluded: false,
      },
    })),
  };

  return (
    <>
      <JsonLd data={softwareLd} />
      <JsonLd
        data={faqLd(
          FAQ_KEYS.map((k) => ({
            question: t(`faq.items.${k}.question`),
            answer: t(`faq.items.${k}.answer`),
          })),
        )}
      />
      {children}
    </>
  );
}

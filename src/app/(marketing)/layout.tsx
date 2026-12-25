import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { MARKETING_CLIENT_NAMESPACES, pickMessages } from '@/i18n/client-messages';
import Header from '@/components/marketing/Header';
import Footer from '@/components/marketing/Footer';
import { InAppMode } from '@/components/marketing/InAppMode';
import { dmSerifDisplayTitres } from '@/app/fonts-titres';
import { JsonLd } from '@/components/shared/JsonLd';
import { marketingOpenGraph } from '@/lib/seo';
import { OFFICIAL_SUPPORT_PHONE } from '@/lib/support-contact';

export const revalidate = 3600; // ISR: regenerate every hour

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com'),
    title: {
      template: '%s | ATTABL',
      default: 'ATTABL - Menu Digital & Gestion pour la Restauration',
    },
    description:
      'Menu digital, commandes, stock et rapports en temps réel. Pour restaurants, hôtels et fast-foods.',
    openGraph: marketingOpenGraph(await getLocale()),
  };
}

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';

// Static Organization structured data (not user content) for rich results.
const organizationLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'ATTABL',
  url: BASE_URL,
  logo: `${BASE_URL}/icons/icon-512.png`,
  description:
    'Menu digital, commandes, stock et rapports en temps réel. Pour restaurants, hôtels et fast-foods.',
  email: 'contact@attabl.com',
  telephone: OFFICIAL_SUPPORT_PHONE,
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Saaba',
    addressLocality: 'Ouagadougou',
    addressCountry: 'BF',
  },
  areaServed: ['Burkina Faso', "Côte d'Ivoire", 'Sénégal', 'Cameroun', 'Gabon', 'Tchad', 'Congo'],
};

const websiteLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'ATTABL',
  url: BASE_URL,
};

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  // Only the messages the marketing client components read (see
  // src/i18n/client-messages.ts): the full catalog was three quarters of the HTML.
  const messages = pickMessages(await getMessages(), MARKETING_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider messages={messages}>
      <div
        className={`${dmSerifDisplayTitres.variable} marketing-shell overflow-x-clip bg-white font-[family-name:var(--font-geist-sans)] text-zinc-950 antialiased dark:bg-zinc-950 dark:text-zinc-50`}
      >
        <JsonLd data={organizationLd} />
        <JsonLd data={websiteLd} />
        <InAppMode />
        <Header />
        <main>{children}</main>
        <Footer />
      </div>
    </NextIntlClientProvider>
  );
}

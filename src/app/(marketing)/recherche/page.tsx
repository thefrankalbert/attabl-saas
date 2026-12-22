import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PAGE_CONTAINER, PageIntro } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';
import { SearchClient, type SearchEntry } from './SearchClient';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing.recherche');
  return {
    alternates: { canonical: '/recherche' },
    title: t('metaTitle'),
    description: t('metaDescription'),
    robots: { index: false, follow: true },
  };
}

/**
 * Ce que la recherche du site peut trouver.
 *
 * ELLE NE LIT PAS LE CONTENU DES PAGES: elle filtre ces entrees sur leur titre
 * et leur description, rediges a la main dans les fichiers de traduction. Une
 * page absente d'ici est introuvable, et un mot absent de sa description ne
 * donne aucun resultat - meme s'il figure dix fois dans la page.
 *
 * C'est pourquoi les descriptions reprennent les mots que les restaurateurs
 * tapent vraiment (QR code, mobile money, FCFA, stock, caisse, ticket) plutot
 * que du vocabulaire interne.
 *
 * Complete le 2026-11-06: les trois articles du blog, le support et les pages
 * legales manquaient. Quelqu'un qui cherchait "QR code" ou "aide" ne trouvait
 * rien alors que la page existait.
 *
 * EN AJOUTANT UNE PAGE AU SITE, ajouter son entree ici ET sa traduction dans
 * `marketing.recherche.pages` (fr-FR et en-US), sinon elle reste introuvable.
 */
export const PAGES = [
  { key: 'solutions', href: '/solutions' },
  { key: 'features', href: '/features' },
  { key: 'pricing', href: '/pricing' },
  { key: 'materiel', href: '/materiel' },
  { key: 'nouveautes', href: '/nouveautes' },
  { key: 'blog', href: '/blog' },
  { key: 'about', href: '/about' },
  { key: 'contact', href: '/contact' },
  { key: 'support', href: '/support' },
  { key: 'legal', href: '/legal' },
  { key: 'privacy', href: '/privacy' },
  // Articles du blog: c'est le contenu qui amene des visiteurs, et il etait
  // le seul a ne pas etre trouvable.
  { key: 'blogStock', href: '/blog/gestion-stock-commerce-afrique' },
  { key: 'blogQrCode', href: '/blog/menu-qr-code-restaurant' },
  { key: 'blogMobileMoney', href: '/blog/pos-mobile-money-afrique' },
  { key: 'blogCost', href: '/blog/cout-d-un-plat-restaurant' },
  { key: 'blogOpen', href: '/blog/checklist-ouverture-fermeture-restaurant' },
  { key: 'blogRamadan', href: '/blog/preparer-ramadan-restaurant' },
  { key: 'blogCaisse', href: '/blog/ecart-de-caisse-restaurant' },
] as const;

export default async function RecherchePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const t = await getTranslations('marketing.recherche');

  const entries: SearchEntry[] = PAGES.map(({ key, href }) => ({
    href,
    title: t(`pages.${key}.title`),
    description: t(`pages.${key}.description`),
  }));

  return (
    <>
      <PageIntro title={t('title')} lead={t('subtitle')} />
      <section className={cn(PAGE_CONTAINER, 'max-w-[900px] py-12 lg:py-16')}>
        <SearchClient
          entries={entries}
          initialQuery={q ?? ''}
          placeholder={t('placeholder')}
          label={t('label')}
          emptyLabel={t('empty')}
        />
      </section>
    </>
  );
}

/**
 * Reperes SEO partages: adresse canonique, etablissements indexables, coordonnees.
 */
import { countryIsoCode } from '@/lib/timezones';

export const SITE_URL = 'https://attabl.com';

/**
 * Etablissements presents dans les resultats de recherche (sitemap +
 * metadonnees). Les autres sont en noindex et hors sitemap par defaut.
 * Pour en referencer un nouveau, ajouter son slug ici.
 */
const INDEXABLE_SITES: ReadonlySet<string> = new Set(['radisson-blu-n-djamena']);

export function isIndexableSite(slug: string): boolean {
  return INDEXABLE_SITES.has(slug);
}

/** Une seule adresse par menu, quel que soit l'hote demande. */
export function siteCanonical(slug: string, path: '' | '/menu' = ''): string {
  return `${SITE_URL}/sites/${slug}${path}`;
}

/** Nom, adresse, telephone: identiques partout (site, donnees structurees, fiche Google). */
export const NAP_ADDRESS = 'Saaba, Ouagadougou, Burkina Faso';

export function ogLocale(locale: string): 'en_US' | 'fr_FR' {
  return locale.startsWith('en') ? 'en_US' : 'fr_FR';
}

/** Open Graph commun aux pages vitrine. `./` est resolu en adresse de la page. */
export function marketingOpenGraph(locale: string) {
  return { siteName: 'ATTABL', locale: ogLocale(locale), type: 'website', url: './' } as const;
}

/** Adresse schema.org d'un etablissement: rien d'invente, pays en code ISO ou absent. */
export function postalAddressLd(place: {
  address?: string | null;
  city?: string | null;
  country?: string | null;
}) {
  return {
    '@type': 'PostalAddress',
    streetAddress: place.address || undefined,
    addressLocality: place.city || undefined,
    addressCountry: countryIsoCode(place.country),
  };
}

export function faqLd(items: ReadonlyArray<{ question: string; answer: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

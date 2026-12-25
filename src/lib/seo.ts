/**
 * Reperes SEO partages: adresse canonique, etablissements indexables, coordonnees.
 */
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

/** Open Graph commun aux pages vitrine. `./` est resolu en adresse de la page. */
export const MARKETING_OPEN_GRAPH = {
  siteName: 'ATTABL',
  locale: 'fr_FR',
  type: 'website',
  url: './',
} as const;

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

import { ARTICLES } from '@/app/(marketing)/blog/articles';
import { PLAN_AMOUNTS } from '@/lib/billing/pricing';
import fr from '@/messages/fr-FR.json';
import { NAP_ADDRESS, SITE_URL } from '@/lib/seo';
import { OFFICIAL_SUPPORT_PHONE } from '@/lib/support-contact';

export const dynamic = 'force-static';

export function GET() {
  const offres = (['starter', 'pro', 'business'] as const).map(
    (plan) =>
      `- ${fr.marketing.pricing.plans[plan].title} : ${PLAN_AMOUNTS[plan].monthly} FCFA HT par mois`,
  );
  const articles = ARTICLES.map(
    (a) => `- [${fr.marketing.blog.articles[a.key].title}](${SITE_URL}/blog/${a.slug})`,
  );
  const lines = [
    '# ATTABL',
    '',
    '> Caisse, commandes, menu QR, cuisine et stock pour les restaurants, hôtels et fast-foods en Afrique francophone.',
    '',
    `Contact : ${NAP_ADDRESS}, ${OFFICIAL_SUPPORT_PHONE}, contact@attabl.com`,
    "Pays : Burkina Faso, Côte d'Ivoire, Sénégal, Cameroun, Gabon, Tchad, Congo",
    '',
    '## Tarifs',
    ...offres,
    '- Essai de 14 jours sans carte bancaire',
    '',
    '## Pages',
    `- [Fonctionnalités](${SITE_URL}/features)`,
    `- [Tarifs](${SITE_URL}/pricing)`,
    `- [Pour qui](${SITE_URL}/solutions)`,
    `- [Matériel compatible](${SITE_URL}/materiel)`,
    `- [Support](${SITE_URL}/support)`,
    `- [Contact](${SITE_URL}/contact)`,
    '',
    '## Articles',
    ...articles,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

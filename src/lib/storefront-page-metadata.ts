import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { getCachedMenuData, getCachedTenant } from '@/lib/cache';
import { getStorefrontTenant } from '@/lib/billing/storefront-tenant';
import { establishmentTypeLabelKey } from '@/lib/establishment-types';
import { isIndexableSite, ogLocale, SITE_URL, siteCanonical } from '@/lib/seo';
import { dedupeCategoriesByName } from '@/lib/utils/dedupe-categories';
import { getTranslatedContent } from '@/lib/utils/translate';
import type { Tenant } from '@/types/admin.types';

// C-024: restaurant inexistant: titre honnete, et jamais indexe.
const NOT_FOUND: Metadata = {
  title: 'Page introuvable | ATTABL',
  robots: { index: false, follow: false },
};

/**
 * Titre d'onglet d'une page de la vitrine convive: "Mon panier - Le Jardin | ATTABL".
 * Six pages (panier, commandes, suivi, parametres, accueil, confirmation) portaient
 * le titre marketing generique (audit du 2026-11-24). Le libelle vient des
 * traductions `tenant` deja affichees dans la page, donc il suit la langue.
 * Pages utilitaires: jamais indexees.
 */
export async function storefrontPageMetadata(site: string, key: string): Promise<Metadata> {
  const tenant = await getCachedTenant(site);
  if (!tenant) return NOT_FOUND;
  const t = await getTranslations('tenant');
  return {
    title: `${t(key)} - ${tenant.name} | ATTABL`,
    robots: { index: false, follow: false },
  };
}

/** Type, ville et premieres categories, dans la langue du visiteur. */
async function menuSummary(tenant: Tenant, lang: 'fr' | 'en') {
  // Vitrine fermee: la carte ne sort pas, meme dans les metadonnees.
  const { access } = await getStorefrontTenant(tenant.slug);
  const menu = access === 'closed' ? null : await getCachedMenuData(tenant.id);
  const typeKey =
    tenant.establishment_type === 'other'
      ? undefined
      : establishmentTypeLabelKey(tenant.establishment_type);
  const type = typeKey ? (await getTranslations('onboarding'))(typeKey) : null;
  const place = [type, tenant.city].filter(Boolean).join(', ');
  const categories = dedupeCategoriesByName(menu?.categories ?? [])
    .slice(0, 3)
    .map((c) => getTranslatedContent(lang, c.name, c.name_en))
    .join(', ');
  const cover = [...(menu?.menus ?? []), ...(menu?.categories ?? [])].find(
    (entry) => entry.image_url,
  )?.image_url;
  return { details: place ? ` (${place})` : '', categories, cover };
}

/** Metadonnees de l'accueil (`path` vide) et de la carte (`/menu`) d'un restaurant. */
export async function storefrontMenuMetadata(site: string, path: '' | '/menu'): Promise<Metadata> {
  const tenant = await getCachedTenant(site);
  if (!tenant) return NOT_FOUND;

  const [t, locale] = await Promise.all([getTranslations('tenant'), getLocale()]);
  const lang = locale.startsWith('en') ? 'en' : 'fr';
  const { details, categories, cover } = await menuSummary(tenant, lang);
  const values = { name: tenant.name, details, categories };
  // La carte et l'accueil ont chacun leur description.
  const key = path ? 'seoMenuDescription' : 'seoDescription';
  const description = t(categories ? `${key}WithCategories` : key, values);
  const title = path ? `${tenant.name} - Menu` : `${tenant.name} - Menu Digital`;
  const url = siteCanonical(tenant.slug, path);

  return {
    title: `${title} | ATTABL`,
    description,
    alternates: { canonical: url },
    ...(isIndexableSite(tenant.slug) ? {} : { robots: { index: false, follow: false } }),
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      siteName: 'ATTABL',
      locale: ogLocale(locale),
      images: [{ url: cover || tenant.logo_url || `${SITE_URL}/icons/icon-512.png` }],
    },
  };
}

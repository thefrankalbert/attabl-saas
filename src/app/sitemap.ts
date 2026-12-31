import type { MetadataRoute } from 'next';
import { ARTICLES } from '@/app/(marketing)/blog/articles';
import { storefrontAccess } from '@/lib/billing/storefront-access';
import { TENANT_LOCK_COLUMNS } from '@/lib/billing/tenant-lock';
import { isIndexableSite, siteCanonical } from '@/lib/seo';
import { createAdminClient } from '@/lib/supabase/admin';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Static marketing pages. Per-industry routes (/restaurants, /hotels, ...) now
  // 308-redirect to /solutions#ind-*, so only the canonical /solutions is listed.
  const marketingRoutes: {
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
    priority: number;
  }[] = [
    { path: '', changeFrequency: 'weekly', priority: 1.0 },
    { path: '/pricing', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/features', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/solutions', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/materiel', changeFrequency: 'monthly', priority: 0.6 },
    { path: '/support', changeFrequency: 'monthly', priority: 0.6 },
    { path: '/nouveautes', changeFrequency: 'weekly', priority: 0.6 },
    { path: '/blog', changeFrequency: 'weekly', priority: 0.6 },
    { path: '/about', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/contact', changeFrequency: 'monthly', priority: 0.5 },
  ];
  const staticPages: MetadataRoute.Sitemap = marketingRoutes.map((r) => ({
    url: `${BASE_URL}${r.path}`,
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));
  const blogPages: MetadataRoute.Sitemap = ARTICLES.map((a) => ({
    url: `${BASE_URL}/blog/${a.slug}`,
    lastModified: new Date(a.date),
    changeFrequency: 'monthly' as const,
    priority: 0.5,
  }));

  // Dynamic tenant menu pages
  let tenantPages: MetadataRoute.Sitemap = [];
  try {
    const supabase = createAdminClient();
    const { data: tenants } = await supabase
      .from('tenants')
      .select(`slug, updated_at, freeze_reason, ${TENANT_LOCK_COLUMNS}`)
      .eq('onboarding_completed', true)
      .is('deleted_at', null);

    if (tenants) {
      // La liste indexable de lib/seo; accueil et carte, a leur adresse canonique.
      tenantPages = tenants
        // Meme regle que la vitrine: une carte fermee ne se propose pas aux moteurs.
        .filter((tenant) => isIndexableSite(tenant.slug) && storefrontAccess(tenant) !== 'closed')
        .flatMap((tenant) =>
          (['', '/menu'] as const).map((path) => ({
            url: siteCanonical(tenant.slug, path),
            ...(tenant.updated_at ? { lastModified: new Date(tenant.updated_at) } : {}),
            changeFrequency: 'daily' as const,
            priority: 0.6,
          })),
        );
    }
  } catch {
    // Sitemap generation should never fail - return static pages only
  }

  return [...staticPages, ...blogPages, ...tenantPages];
}

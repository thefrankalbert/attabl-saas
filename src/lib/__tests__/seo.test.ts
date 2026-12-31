import { describe, it, expect, vi } from 'vitest';

// Deux restaurants en service: le plan du site ecarte aussi une vitrine fermee.
const enService = { is_active: true, subscription_status: 'active' };
const rows = [
  { slug: 'radisson-blu-n-djamena', updated_at: '2026-12-01T00:00:00Z', ...enService },
  { slug: 'restaurant-fictif', updated_at: '2026-12-01T00:00:00Z', ...enService },
];

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ is: async () => ({ data: rows }) }) }) }),
  }),
}));
vi.mock('@/lib/cache', () => ({
  getCachedTenant: async (slug: string) => ({ id: slug, slug, name: slug, city: 'Ouagadougou' }),
  getCachedMenuData: async () => ({ categories: [], menus: [] }),
}));
vi.mock('@/lib/billing/storefront-tenant', () => ({
  getStorefrontTenant: async () => ({ access: 'open' }),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'fr-FR',
  getTranslations: async () => (key: string) => key,
}));

import sitemap from '@/app/sitemap';
import { isIndexableSite, postalAddressLd } from '@/lib/seo';
import { storefrontMenuMetadata } from '@/lib/storefront-page-metadata';

describe('etablissements indexables', () => {
  it('ne reference que les clients de la liste', () => {
    expect(isIndexableSite('radisson-blu-n-djamena')).toBe(true);
    expect(isIndexableSite('restaurant-fictif')).toBe(false);
  });

  it('met dans le sitemap leur accueil et leur carte, et rien pour les autres', async () => {
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain('https://attabl.com/sites/radisson-blu-n-djamena');
    expect(urls).toContain('https://attabl.com/sites/radisson-blu-n-djamena/menu');
    expect(urls.some((url) => url.includes('restaurant-fictif'))).toBe(false);
  });

  it('pose une seule adresse canonique et laisse indexer un vrai client', async () => {
    const metadata = await storefrontMenuMetadata('radisson-blu-n-djamena', '/menu');

    expect(metadata.alternates?.canonical).toBe(
      'https://attabl.com/sites/radisson-blu-n-djamena/menu',
    );
    expect(metadata.openGraph?.url).toBe('https://attabl.com/sites/radisson-blu-n-djamena/menu');
    expect(metadata.robots).toBeUndefined();
  });

  it('met les autres en noindex', async () => {
    const metadata = await storefrontMenuMetadata('restaurant-fictif', '');

    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

describe('descriptions et adresse', () => {
  it('decrit la carte autrement que l accueil', async () => {
    const home = await storefrontMenuMetadata('radisson-blu-n-djamena', '');
    const menu = await storefrontMenuMetadata('radisson-blu-n-djamena', '/menu');

    expect(menu.description).not.toBe(home.description);
  });

  it.each([
    ['Tchad', 'TD'],
    ['Burkina Faso', 'BF'],
    ["C\u00f4te d'Ivoire", 'CI'],
    ['td', 'TD'],
    ['Congo', undefined],
    ['Atlantide', undefined],
    ['', undefined],
  ])('declare le pays "%s" en code ISO ou pas du tout', (country, code) => {
    expect(postalAddressLd({ country }).addressCountry).toBe(code);
  });
});

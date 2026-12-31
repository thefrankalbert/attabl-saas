import { describe, it, expect, vi } from 'vitest';

const lignes = [
  { slug: 'ouvert', updated_at: null, is_active: true, subscription_status: 'active' },
  {
    slug: 'suspendu',
    updated_at: null,
    is_active: true,
    subscription_status: 'active',
    suspended_at: '2026-12-01T00:00:00Z',
  },
  { slug: 'coupe', updated_at: null, is_active: false, subscription_status: 'frozen' },
];

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ is: () => Promise.resolve({ data: lignes }) }) }),
    }),
  }),
}));
vi.mock('@/lib/seo', async (original) => ({
  ...(await original<typeof import('@/lib/seo')>()),
  isIndexableSite: () => true,
}));

describe('sitemap', () => {
  it('ne liste que les restaurants dont la vitrine est ouverte', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const urls = (await sitemap()).map((entree) => entree.url);
    expect(urls.some((url) => url.includes('ouvert'))).toBe(true);
    expect(urls.some((url) => url.includes('suspendu'))).toBe(false);
    expect(urls.some((url) => url.includes('coupe'))).toBe(false);
  });
});

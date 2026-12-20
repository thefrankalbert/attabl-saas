import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';

// A hotel with two spaces (Panorama, Lobby Bar). A guest seated at a Lobby table
// must see only the Lobby cartes, categories and dishes on the home page; a
// browsing guest (no table) sees everything, as before.

const cookieJar: Record<string, string> = {};

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (name in cookieJar ? { value: cookieJar[name] } : undefined),
  }),
}));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  getLocale: async () => 'fr-FR',
  getTranslations: async () => (key: string) => key,
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));

type Row = Record<string, unknown>;
const DB: Record<string, Row[]> = {
  categories: [
    { id: 'cp', tenant_id: 'tenant-1', menu_id: 'mp', name: 'Grillades', is_active: true },
    { id: 'cl', tenant_id: 'tenant-1', menu_id: 'ml', name: 'Cocktails', is_active: true },
    { id: 'cs', tenant_id: 'tenant-1', menu_id: 'ms', name: 'Boissons', is_active: true },
    { id: 'cx', tenant_id: 'tenant-2', menu_id: 'mx', name: 'Autre resto', is_active: true },
  ],
  menus: [
    { id: 'mp', tenant_id: 'tenant-1', venue_id: 'pano', name: 'Carte Panorama', is_active: true },
    { id: 'ml', tenant_id: 'tenant-1', venue_id: 'lobby', name: 'Carte Lobby', is_active: true },
    { id: 'ms', tenant_id: 'tenant-1', venue_id: null, name: 'Boissons', is_active: true },
  ],
  zones: [
    { id: 'zp', tenant_id: 'tenant-1', venue_id: 'pano' },
    { id: 'zl', tenant_id: 'tenant-1', venue_id: 'lobby' },
    { id: 'zx', tenant_id: 'tenant-2', venue_id: 'lobby' },
  ],
  tables: [
    { id: 't1', tenant_id: 'tenant-1', zone_id: 'zp', table_number: 'P01', is_active: true },
    { id: 't2', tenant_id: 'tenant-1', zone_id: 'zl', table_number: 'LE10', is_active: true },
    // Same code as a Lobby table, but of ANOTHER restaurant.
    { id: 't3', tenant_id: 'tenant-2', zone_id: 'zx', table_number: 'OTHER-1', is_active: true },
  ],
  menu_items: [
    {
      id: 'ip',
      tenant_id: 'tenant-1',
      category_id: 'cp',
      name: 'Entrecote',
      price: 10,
      is_available: true,
      is_featured: true,
    },
    {
      id: 'il',
      tenant_id: 'tenant-1',
      category_id: 'cl',
      name: 'Mojito',
      price: 5,
      is_available: true,
      is_featured: true,
    },
  ],
};

vi.mock('@/lib/supabase/server', () => {
  const makeBuilder = (table: string) => {
    let rows = DB[table] ?? [];
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = (col: string, value: unknown) => {
      rows = rows.filter((r) => r[col] === value);
      return builder;
    };
    builder.in = (col: string, values: unknown[]) => {
      rows = rows.filter((r) => values.includes(r[col]));
      return builder;
    };
    for (const m of ['is', 'order', 'limit']) builder[m] = () => builder;
    builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null });
    return builder;
  };
  return {
    createClient: async () => ({
      from: (table: string) => makeBuilder(table),
      rpc: () => makeBuilder('ads'),
    }),
  };
});

const TENANT = {
  id: 'tenant-1',
  name: 'Hotel',
  slug: 'hotel',
  is_active: true,
  subscription_status: 'active',
  currency: 'XOF',
  opening_hours: null,
  logo_url: null,
};
vi.mock('@/lib/cache', () => ({
  getCachedTenant: async () => TENANT,
  getCachedTenantOrThrow: async () => TENANT,
  getTableOccupied: async () => false,
  // Zones are closed to anon: the home reads them through the cached payload.
  getCachedMenuData: async (tenantId: string) => ({
    zones: DB.zones.filter((z) => z.tenant_id === tenantId),
  }),
}));
vi.mock('@/lib/billing/tenant-billing-ids', () => ({
  getTenantBillingIds: () => {
    throw new Error('service_role read for a tenant without an expired trial');
  },
}));

const stub = (name: string) => {
  const C = () => null;
  C.displayName = name;
  return C;
};
vi.mock('@/components/tenant/client/HomeHeaderClient', () => ({
  HomeHeaderClient: stub('HomeHeaderClient'),
}));
vi.mock('@/components/tenant/TableOccupiedNotice', () => ({
  TableOccupiedNotice: stub('TableOccupiedNotice'),
}));
vi.mock('@/components/tenant/client/CategoryTile', () => ({ CategoryRail: stub('CategoryRail') }));
vi.mock('@/components/tenant/client/HomeItemsSection', () => ({
  HomeItemsSection: stub('HomeItemsSection'),
}));
vi.mock('@/components/tenant/client/HomeHero', () => ({ HomeHero: stub('HomeHero') }));
vi.mock('@/components/tenant/client/SectionHeader', () => ({
  SectionHeader: stub('SectionHeader'),
}));
vi.mock('@/components/tenant/client/CategoryIcon', () => ({
  deriveCategoryIconKey: () => 'default',
  getCategoryColors: () => ({ bg: '', fg: '' }),
}));
vi.mock('@/components/tenant/client/Photo', () => ({ Photo: stub('Photo') }));

function collectProps(node: ReactNode, name: string, out: Record<string, unknown>[] = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => collectProps(child, name, out));
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<Record<string, unknown>>;
  if ((el.type as { displayName?: string }).displayName === name) out.push(el.props);
  collectProps(el.props.children as ReactNode, name, out);
  return out;
}

async function renderHome(query: string) {
  const { default: HomePage } = await import('../page');
  const tree = await HomePage({
    params: Promise.resolve({ site: 'hotel' }),
    searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))),
  });
  return {
    menus: collectProps(tree, 'Photo').map((p) => p.alt),
    categories: collectProps(tree, 'CategoryRail').flatMap((p) =>
      (p.categories as { label: string }[]).map((c) => c.label),
    ),
    hero: (collectProps(tree, 'HomeHero')[0]?.item as { id: string } | undefined)?.id,
    featured: (
      collectProps(tree, 'HomeItemsSection').find((p) => p.variant === 'featured')?.full as
        { id: string }[] | undefined
    )?.map((i) => i.id),
  };
}

describe('storefront root page - space of the table', () => {
  beforeEach(() => {
    for (const k of Object.keys(cookieJar)) delete cookieJar[k];
  });

  it('a Lobby table (?table=LE10) sees only the Lobby cartes, categories and dishes', async () => {
    const home = await renderHome('v=lobby&table=LE10');
    expect(home.menus).toEqual(['Carte Lobby', 'Boissons']);
    expect(home.categories).toEqual(['Cocktails', 'Boissons']);
    expect(home.hero).toBe('il');
    expect(home.featured).toEqual(['il']);
  });

  it('a Panorama table gets the other side (witness: the scope is not hard-wired)', async () => {
    const home = await renderHome('table=P01');
    expect(home.menus).toEqual(['Carte Panorama', 'Boissons']);
    expect(home.categories).toEqual(['Grillades', 'Boissons']);
    expect(home.hero).toBe('ip');
  });

  it('keeps the space on a link that dropped ?table= (remembered table cookie)', async () => {
    cookieJar.attabl_hotel_table = 'LE10';
    const home = await renderHome('');
    expect(home.menus).toEqual(['Carte Lobby', 'Boissons']);
    expect(home.hero).toBe('il');
  });

  it('browsing without a table is unchanged: every space, every dish', async () => {
    const home = await renderHome('');
    expect(home.menus).toEqual(['Carte Panorama', 'Carte Lobby', 'Boissons']);
    expect(home.categories).toEqual(['Grillades', 'Cocktails', 'Boissons']);
    expect(home.featured).toEqual(['ip', 'il']);
  });

  it('ignores a table of another restaurant, in the url or in the cookie', async () => {
    const fromUrl = await renderHome('table=OTHER-1');
    expect(fromUrl.menus).toEqual(['Carte Panorama', 'Carte Lobby', 'Boissons']);
    cookieJar.attabl_hotel_table = 'OTHER-1';
    const fromCookie = await renderHome('');
    expect(fromCookie.menus).toEqual(['Carte Panorama', 'Carte Lobby', 'Boissons']);
    expect(fromCookie.categories).not.toContain('Autre resto');
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';

// /menu reads the remembered-table cookie on the server so the first render is
// already scoped to the table's space (no flash of every space before hydration).

const cookieJar: Record<string, string> = {};

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (name in cookieJar ? { value: cookieJar[name] } : undefined),
  }),
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('next-intl/server', () => ({ getMessages: async () => ({}) }));

const TENANT = {
  id: 'tenant-1',
  name: 'Hotel',
  slug: 'hotel',
  is_active: true,
  subscription_status: 'active',
  currency: 'XOF',
  opening_hours: null as Record<string, { open: string; close: string }> | null,
  logo_url: null,
};
vi.mock('@/lib/cache', () => ({
  getCachedTenant: async () => TENANT,
  getCachedTenantOrThrow: async () => TENANT,
  getTableOccupied: async () => false,
  toPublicTenant: (t: unknown) => t,
  getCachedMenuData: async () => ({
    venues: [],
    categories: [],
    menuItems: [],
    menus: [],
    transversalMenus: [],
    zones: [],
    // Only this restaurant's tables: a table of another one is simply absent.
    tables: [{ table_number: 'LE10', is_active: true }],
  }),
}));
vi.mock('@/lib/billing/tenant-billing-ids', () => ({
  getTenantBillingIds: () => {
    throw new Error('service_role read for a tenant without an expired trial');
  },
}));
const Client = () => null;
Client.displayName = 'ClientMenuDetailPage';
vi.mock('@/components/tenant/ClientMenuDetailPage', () => ({ default: Client }));

function clientProps(node: ReactNode): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const f = clientProps(c);
      if (f) return f;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown>>;
  if ((el.type as { displayName?: string }).displayName === 'ClientMenuDetailPage') return el.props;
  return clientProps(el.props.children as ReactNode);
}

async function render(query: string) {
  const { default: MenuPage } = await import('../menu/page');
  const tree = await MenuPage({
    params: Promise.resolve({ site: 'hotel' }),
    searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))),
  });
  return clientProps(tree);
}

describe('storefront /menu - remembered table cookie', () => {
  beforeEach(() => {
    for (const k of Object.keys(cookieJar)) delete cookieJar[k];
  });

  it('hands the remembered table to the client for a scoped first render', async () => {
    cookieJar.attabl_hotel_table = 'LE10';
    expect((await render(''))?.rememberedTable).toBe('LE10');
  });

  it('witness: no cookie, nothing remembered', async () => {
    expect((await render(''))?.rememberedTable).toBeUndefined();
  });

  it('ignores a cookie table that is not one of this restaurant', async () => {
    cookieJar.attabl_hotel_table = 'OTHER-1';
    expect((await render(''))?.rememberedTable).toBeUndefined();
  });
});

// D1 (decision du proprietaire 20/12): hors horaires, la carte PREVIENT le
// client (bandeau) et ne bloque rien.
describe('storefront /menu - opening hours warning', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Samedi 19/12/2026 12:00 UTC.
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    TENANT.opening_hours = null;
  });

  it('closed outside opening hours: the client is told the restaurant is closed', async () => {
    TENANT.opening_hours = { mon: { open: '08:00', close: '22:00' } };
    expect((await render(''))?.isOpen).toBe(false);
  });

  it('witness: inside opening hours, open', async () => {
    TENANT.opening_hours = { sat: { open: '00:00', close: '23:59' } };
    expect((await render(''))?.isOpen).toBe(true);
  });

  it('witness: no hours set, never shown as closed', async () => {
    expect((await render(''))?.isOpen).toBe(true);
  });
});

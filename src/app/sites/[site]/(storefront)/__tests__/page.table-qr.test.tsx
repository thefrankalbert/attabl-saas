import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { buildQRUrl } from '@/lib/qr/build-qr-url';

// A table QR without a menu slug points at the storefront ROOT (`/?table=X`),
// and codes are already printed that way. Before the fix the root page never
// read searchParams, so the table was never persisted and the order reached
// the kitchen with table_number NULL. This proves the root entry hands the
// scanned table to the client (which persists it for the cart).

const getTableOccupied = vi.fn(async () => false);

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  getLocale: async () => 'fr-FR',
  getTranslations: async () => (key: string) => key,
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/supabase/server', () => {
  // The restaurant's active tables: the page now keeps only a KNOWN scanned
  // table (C-061), so the fixtures used below must exist.
  const result = {
    data: [
      { table_number: 'TER-1', is_active: true },
      { table_number: 'SAL-2', is_active: true },
    ],
    error: null,
  };
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is', 'order', 'limit', 'in']) {
    builder[m] = () => builder;
  }
  builder.then = (resolve: (v: typeof result) => unknown) => resolve(result);
  // The client itself must not be thenable, or `await createClient()` unwraps it.
  return { createClient: async () => ({ from: () => builder, rpc: () => builder }) };
});
const TENANT = {
  id: 'tenant-1',
  name: 'Resto',
  slug: 'resto',
  is_active: true,
  subscription_status: 'active',
  currency: 'XOF',
  opening_hours: null as Record<string, { open: string; close: string }> | null,
  logo_url: null,
};
vi.mock('@/lib/cache', () => ({
  getCachedTenant: async () => TENANT,
  getCachedTenantOrThrow: async () => TENANT,
  getTableOccupied: (...args: unknown[]) => getTableOccupied(...(args as [])),
  getCachedMenuData: async () => ({ zones: [] }),
}));

// The storefront access rule reads Stripe ids in service_role ('server-only')
// only for an expired trial. This tenant is subscribed: the read must not happen.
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
vi.mock('@/components/tenant/ClosedNowNotice', () => ({
  ClosedNowNotice: stub('ClosedNowNotice'),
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

function findProps(node: ReactNode, name: string): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, name);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown>>;
  const type = el.type as { displayName?: string };
  if (type.displayName === name) return el.props;
  return findProps(el.props.children as ReactNode, name);
}

async function renderRoot(qrUrl: string) {
  const { default: HomePage } = await import('../page');
  const url = new URL(qrUrl);
  return HomePage({
    params: Promise.resolve({ site: 'resto' }),
    searchParams: Promise.resolve(Object.fromEntries(url.searchParams)),
  });
}

describe('storefront root page - table QR', () => {
  beforeEach(() => getTableOccupied.mockClear());

  it('a printed root QR (/?table=TER-1) hands the table to the client header', async () => {
    const qrUrl = buildQRUrl('https://resto.attabl.com', 'TER-1');
    expect(new URL(qrUrl).pathname).toBe('/');

    const tree = await renderRoot(qrUrl);

    expect(findProps(tree, 'HomeHeaderClient')?.initialTable).toBe('TER-1');
    expect(findProps(tree, 'TableOccupiedNotice')?.tableNumber).toBe('TER-1');
    expect(getTableOccupied).toHaveBeenCalledWith('tenant-1', 'TER-1');
  });

  it('honors the legacy short ?t= param like /menu does', async () => {
    const tree = await renderRoot('https://resto.attabl.com/?t=SAL-2');
    expect(findProps(tree, 'HomeHeaderClient')?.initialTable).toBe('SAL-2');
  });

  it('an unknown table in the url (?table=TAB-99) is ignored (C-061)', async () => {
    const tree = await renderRoot('https://resto.attabl.com/?table=TAB-99');
    expect(findProps(tree, 'HomeHeaderClient')?.initialTable).toBeUndefined();
    expect(getTableOccupied).not.toHaveBeenCalled();
  });

  it('no table in the url: nothing to persist, no occupancy lookup', async () => {
    const tree = await renderRoot('https://resto.attabl.com/');
    expect(findProps(tree, 'HomeHeaderClient')?.initialTable).toBeUndefined();
    expect(getTableOccupied).not.toHaveBeenCalled();
  });
});

// D1 (decision du proprietaire 20/12): hors horaires, l'accueil PREVIENT le
// client sans bloquer.
describe('storefront root page - opening hours', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Samedi 19/12/2026 16:30 UTC.
    vi.setSystemTime(new Date('2026-12-19T16:30:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    TENANT.opening_hours = null;
  });

  it('closed outside opening hours: the home page warns the customer', async () => {
    TENANT.opening_hours = { mon: { open: '08:00', close: '22:00' } };
    const tree = await renderRoot('https://resto.attabl.com/');
    expect(findProps(tree, 'ClosedNowNotice')?.isOpen).toBe(false);
  });

  it('witness: no hours set, never shown as closed', async () => {
    const tree = await renderRoot('https://resto.attabl.com/');
    expect(findProps(tree, 'ClosedNowNotice')?.isOpen).toBe(true);
  });
});

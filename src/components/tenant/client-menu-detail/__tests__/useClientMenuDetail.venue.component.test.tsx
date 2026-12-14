// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useClientMenuDetail, type ClientMenuDetailPageProps } from '../useClientMenuDetail';
import { saveScannedTable } from '@/hooks/useScannedTable';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'fr' }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({ resolveAndFormatPrice: () => '' }),
}));
vi.mock('@/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: () => {} }));

// The cartes come Panorama first, like the server returns them.
const props = {
  tenant: { id: 't1', slug: 'hotel' },
  venues: [
    { id: 'pano', slug: 'panorama', name: 'Panorama' },
    { id: 'lobby', slug: 'lobby', name: 'Le Lobby Bar' },
  ],
  menus: [
    { id: 'm1', slug: 'carte-panorama', venue_id: 'pano' },
    { id: 'm2', slug: 'snacks', venue_id: 'lobby' },
    { id: 'm3', slug: 'boissons', venue_id: null },
  ],
  zones: [{ id: 'zl', venue_id: 'lobby' }],
  tables: [{ table_number: 'LE10', zone_id: 'zl' }],
  categories: [],
  itemsByCategory: [],
} as unknown as ClientMenuDetailPageProps;

describe('useClientMenuDetail - space of the table', () => {
  beforeEach(() => localStorage.clear());

  it('opens the Lobby carte from the Menu button (no ?v=, table remembered)', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() => useClientMenuDetail(props));
    await waitFor(() => expect(result.current.activeMenuSlug).toBe('snacks'));
    expect(result.current.filteredMenus.map((m) => m.slug)).toEqual(['snacks', 'boissons']);
  });

  it('keeps the section of a home tile that only exists in another space', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() =>
      useClientMenuDetail({
        ...props,
        initialSection: 'Grillades',
        categories: [{ id: 'c1', name: 'Grillades', menu_id: 'm1' }],
      } as unknown as ClientMenuDetailPageProps),
    );
    await waitFor(() => expect(result.current.activeMenuSlug).toBe('carte-panorama'));
  });

  it('prefers the space carte holding the section over the other cartes', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() =>
      useClientMenuDetail({
        ...props,
        menus: [...props.menus, { id: 'm4', slug: 'pool', venue_id: 'lobby' }],
        initialSection: 'Douceurs',
        categories: [
          { id: 'c1', name: 'Douceurs', menu_id: 'm1' },
          { id: 'c2', name: 'Douceurs', menu_id: 'm4' },
        ],
      } as unknown as ClientMenuDetailPageProps),
    );
    await waitFor(() => expect(result.current.activeMenuSlug).toBe('pool'));
  });

  it('still lets the customer ask for every space', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() => useClientMenuDetail(props));
    act(() => result.current.setActiveVenueId(null));
    await waitFor(() => expect(result.current.filteredMenus).toHaveLength(3));
  });
});

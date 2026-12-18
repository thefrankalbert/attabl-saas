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

  it('locks a seated guest to his space: no other space, no "all"', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() => useClientMenuDetail(props));
    await waitFor(() => expect(result.current.activeVenueId).toBe('lobby'));
    // Neither the space tabs nor the header switcher of the other space.
    expect(result.current.hideVenueRow).toBe(true);
    act(() => result.current.setActiveVenueId('pano'));
    expect(result.current.activeVenueId).toBe('lobby');
    act(() => result.current.setActiveVenueId(null));
    expect(result.current.activeVenueId).toBe('lobby');
    expect(result.current.filteredMenus.map((m) => m.slug)).toEqual(['snacks', 'boissons']);
  });

  it('keeps a seated guest in his space even when the link opens another carte', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() =>
      useClientMenuDetail({ ...props, initialMenuSlug: 'carte-panorama' }),
    );
    await waitFor(() => expect(result.current.activeMenuSlug).toBe('snacks'));
    expect(result.current.filteredMenus.map((m) => m.slug)).not.toContain('carte-panorama');
  });

  it('locks from the scanned url alone (first visit, nothing remembered yet)', () => {
    const { result } = renderHook(() => useClientMenuDetail({ ...props, initialTable: 'LE10' }));
    expect(result.current.activeVenueId).toBe('lobby');
  });

  it('browsing without a table is unchanged: every space can be picked', async () => {
    const { result } = renderHook(() => useClientMenuDetail(props));
    expect(result.current.activeVenueId).toBeNull();
    expect(result.current.canSwitchMenu).toBe(true);
    act(() => result.current.setActiveVenueId('pano'));
    await waitFor(() => expect(result.current.activeVenueId).toBe('pano'));
    act(() => result.current.setActiveVenueId(null));
    await waitFor(() => expect(result.current.filteredMenus).toHaveLength(3));
  });

  it('ignores a table that is not one of this restaurant (other tenant)', () => {
    saveScannedTable('hotel', 'ZZ99');
    const { result } = renderHook(() => useClientMenuDetail(props));
    expect(result.current.activeVenueId).toBeNull();
    expect(result.current.hideVenueRow).toBe(false);
  });

  it('shows the carte tabs again when ?menu= points to another space (seated)', async () => {
    saveScannedTable('hotel', 'LE10');
    const { result } = renderHook(() =>
      useClientMenuDetail({ ...props, initialMenuSlug: 'carte-panorama' }),
    );
    await waitFor(() => expect(result.current.activeMenuSlug).toBe('snacks'));
    expect(result.current.hideMenuTabsRow).toBe(false);
  });

  it('witness: a ?menu= of the guest space (or browsing) still hides the tabs', async () => {
    saveScannedTable('hotel', 'LE10');
    const seated = renderHook(() => useClientMenuDetail({ ...props, initialMenuSlug: 'snacks' }));
    await waitFor(() => expect(seated.result.current.hideMenuTabsRow).toBe(true));
    localStorage.clear();
    const browsing = renderHook(() =>
      useClientMenuDetail({ ...props, initialMenuSlug: 'carte-panorama' }),
    );
    expect(browsing.result.current.hideMenuTabsRow).toBe(true);
  });

  it('scopes the first render from the server-read cookie table', () => {
    const { result } = renderHook(() => useClientMenuDetail({ ...props, rememberedTable: 'LE10' }));
    expect(result.current.activeVenueId).toBe('lobby');
  });
});

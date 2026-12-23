'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations, useLocale } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';
import { useDisplayCurrency } from '@/contexts/CurrencyContext';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { Venue, Category, MenuItem, Tenant, Zone, Table, Menu } from '@/types/admin.types';
import {
  menusForVenue,
  menusWithSection,
  resolveDefaultVenueId,
  resolveTableVenueId,
} from './default-venue';
import { useAvailabilityOverride, withLiveAvailability } from './useAvailabilityOverride';
import { readScannedTableToken, saveScannedTable, useScannedTable } from '@/hooks/useScannedTable';

// - Types -

export interface ClientMenuDetailPageProps {
  tenant: Tenant;
  venues: Venue[];
  menus: Menu[];
  transversalMenus?: Menu[];
  initialMenuSlug?: string;
  initialTable?: string;
  /** Table kept in the cookie (server-read), so the first render is already scoped. */
  rememberedTable?: string;
  /** True when the scanned table already has an open session (soft warning). */
  tableOccupied?: boolean;
  /** Opening state from the restaurant's hours (soft warning, never blocks). */
  isOpen?: boolean;
  initialVenueSlug?: string;
  initialSection?: string;
  initialItemId?: string;
  categories: Category[];
  itemsByCategory: { id: string; name: string; name_en?: string; items: MenuItem[] }[];
  zones: Zone[];
  tables: Table[];
}

export function useClientMenuDetail({
  tenant,
  venues,
  menus,
  transversalMenus = [],
  initialMenuSlug,
  initialTable,
  rememberedTable,
  initialVenueSlug,
  initialSection,
  initialItemId,
  categories,
  itemsByCategory,
  zones,
  tables,
}: ClientMenuDetailPageProps) {
  const t = useTranslations('tenant');
  const locale = useLocale();
  const lang = locale.startsWith('en') ? 'en' : 'fr';
  const router = useRouter();
  const { toast } = useToast();
  const { resolveAndFormatPrice } = useDisplayCurrency();

  // - State -
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [isTablePickerOpen, setIsTablePickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  // Table from the scanned URL, persisted for the cart; shown in the header.
  const tableNum = useScannedTable(tenant.slug, initialTable);

  // Menu navigation state - auto-select menu containing the target section
  const [activeMenuSlug, setActiveMenuSlug] = useState<string | null>(() => {
    if (initialMenuSlug) return initialMenuSlug;
    if (menus.length <= 1) return menus[0]?.slug || null;

    // If a section is requested, find the menu that contains it
    if (initialSection) {
      const targetCat = categories.find(
        (c) => c.name.toLowerCase() === decodeURIComponent(initialSection).toLowerCase(),
      );
      if (targetCat?.menu_id) {
        // Find the parent menu (or the menu itself)
        const parentMenu = menus.find(
          (m) =>
            m.id === targetCat.menu_id || m.children?.some((ch) => ch.id === targetCat.menu_id),
        );
        if (parentMenu) return parentMenu.slug;
      }
    }

    return menus[0]?.slug || null;
  });
  const [activeSubMenuId, setActiveSubMenuId] = useState<string | null>(() => {
    // If section targets a sub-menu category, auto-select that sub-menu
    if (initialSection && menus.length > 1) {
      const targetCat = categories.find(
        (c) => c.name.toLowerCase() === decodeURIComponent(initialSection).toLowerCase(),
      );
      if (targetCat?.menu_id) {
        const isSubMenu = menus.some((m) => m.children?.some((ch) => ch.id === targetCat.menu_id));
        if (isSubMenu) return targetCat.menu_id;
      }
    }
    return null;
  });

  // A seated customer orders from the space of his table: no other space, no
  // "all". Without a table (browsing) the customer picks freely.
  // undefined = nothing picked yet; null = the customer asked for all of them.
  const seatedVenueId = resolveTableVenueId({
    menus,
    zones,
    tables,
    tableNumber: tableNum ?? initialTable ?? rememberedTable,
  });
  const [pickedVenueId, setActiveVenueId] = useState<string | null | undefined>(undefined);
  const activeVenueId =
    seatedVenueId ??
    (pickedVenueId !== undefined
      ? pickedVenueId
      : resolveDefaultVenueId({
          venues,
          menus,
          venueSlug: initialVenueSlug,
          menuSlug: initialMenuSlug,
        }));

  const { availabilityOverride, applyChange, resyncAvailability } = useAvailabilityOverride(
    tenant.id,
    itemsByCategory,
  );
  // Active category for the single sticky title bar (synced with CategoryNav).
  const [activeCategoryId, setActiveCategoryId] = useState<string>('');

  const [isMenuSheetOpen, setIsMenuSheetOpen] = useState(false);

  // - Scroll to section on mount -
  useEffect(() => {
    if (!initialSection) return;

    const decodedSection = decodeURIComponent(initialSection).toLowerCase();
    // Several cartes can have a section of this name: take the one on screen.
    const matches = categories.filter((c) => c.name.toLowerCase() === decodedSection);
    if (!matches.length) return;

    // Native smooth scroll is a silent no-op on the #main-content scroller, so
    // jump the scroller directly (instant is fine for a mount-time deep link).
    // STICKY_OFFSET matches the section's scroll-mt-[170px] sticky stack.
    const scrollToCategory = () => {
      const scroller = document.getElementById('main-content');
      const el = matches.map((c) => document.getElementById(`cat-${c.id}`)).find(Boolean);
      if (scroller && el) {
        // Nudge by the section's live distance from the sticky band (169px),
        // same rect-based method as CategoryNav (robust to offsetParent chains).
        const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const delta = el.getBoundingClientRect().top - 169;
        scroller.scrollTop = Math.max(0, Math.min(scroller.scrollTop + delta, maxTop));
        return true;
      }
      return false;
    };

    // Try after initial render, retry if element not yet in DOM
    let t2: ReturnType<typeof setTimeout> | null = null;
    const t1 = setTimeout(() => {
      if (!scrollToCategory()) {
        t2 = setTimeout(scrollToCategory, 600);
      }
    }, 300);

    return () => {
      clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [initialSection, categories]);

  // - Open item detail from URL param -
  // Once per link: a menu refresh must not reopen the sheet or reset its choices.
  const openedLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialItemId || openedLinkRef.current === initialItemId) return;
    for (const group of itemsByCategory) {
      const found = group.items.find((i) => i.id === initialItemId);
      if (found) {
        openedLinkRef.current = initialItemId;
        setSelectedItem(found);
        return;
      }
    }
  }, [initialItemId, itemsByCategory]);

  // Realtime subscriptions.
  // Availability toggles (the most frequent staff action) are applied to local
  // state incrementally - no server round-trip, no full re-render. Structural
  // changes (item add/remove, category edits) still need the full cached menu
  // payload (with modifiers) re-fetched from the server, but we DEBOUNCE that
  // refresh so a burst of staff edits collapses into a single refresh per
  // device instead of one full server re-render per row changed.
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleRealtimeRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      router.refresh();
    }, 1500);
  }, [router]);

  // Clear any pending debounced refresh on unmount (no leaked timer).
  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, []);

  useRealtimeSubscription<{ id: string; is_available: boolean }>({
    channelName: `menu_items_realtime_${tenant.id}`,
    table: 'menu_items',
    filter: `tenant_id=eq.${tenant.id}`,
    onUpdate: (record) => applyChange(record.id, record.is_available),
    onInsert: scheduleRealtimeRefresh,
    onDelete: scheduleRealtimeRefresh,
    // Back after a gap: availability from the database, adds/removals by refresh.
    onReconnect: () => {
      void resyncAvailability();
      scheduleRealtimeRefresh();
    },
  });

  useRealtimeSubscription({
    channelName: `categories_realtime_${tenant.id}`,
    table: 'categories',
    filter: `tenant_id=eq.${tenant.id}`,
    onChange: scheduleRealtimeRefresh,
    onReconnect: scheduleRealtimeRefresh,
  });

  // B134: plus d'abonnement en temps reel a `tenants`. La table est sortie de
  // la publication `supabase_realtime` (20260731000100: le flux re-exposait des
  // colonnes revoquees a anon), l'abonnement ne recevait donc plus rien. Les
  // reglages du restaurant (taxe, devise, couleurs) sont relus au chargement de
  // la page; le montant facture est toujours recalcule par le serveur.

  // - Filtering logic -

  // Filter menus by venue
  const filteredMenus = activeVenueId ? menusForVenue(menus, activeVenueId) : menus;

  // Reset menu when venue changes
  useEffect(() => {
    if (filteredMenus.length > 0 && !filteredMenus.find((m) => m.slug === activeMenuSlug)) {
      // The carte holding the asked section, else one of this space before a shared one.
      const next =
        menusWithSection(filteredMenus, categories, initialSection)[0] ??
        filteredMenus.find((m) => m.venue_id === activeVenueId) ??
        filteredMenus[0];
      setActiveMenuSlug(next.slug);
      setActiveSubMenuId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: reset menu only when venue changes, not on every filteredMenus/activeMenuSlug mutation (2026-05-04)
  }, [activeVenueId]);

  const activeMenu = filteredMenus.find((m) => m.slug === activeMenuSlug) || null;

  // Filter items by menu/submenu
  // When multiple menus exist (or transversal menus are present), only show
  // categories explicitly linked to the active menu. Categories with no menu_id
  // are excluded (they must be assigned to a menu in admin).
  const hasMultipleMenus = menus.length > 1 || transversalMenus.length > 0;
  const menuFilteredByCategory = !hasMultipleMenus
    ? itemsByCategory
    : itemsByCategory.filter((cat) => {
        if (!activeMenu) return true;
        const category = categories.find((c) => c.id === cat.id);
        if (!category?.menu_id) return false;
        if (activeSubMenuId) {
          return category.menu_id === activeSubMenuId;
        }
        const activeMenuIds = [activeMenu.id, ...(activeMenu.children?.map((c) => c.id) || [])];
        return activeMenuIds.includes(category.menu_id);
      });

  const allItems = useMemo(() => itemsByCategory.flatMap((cat) => cat.items), [itemsByCategory]);

  // Normalize text: lowercase + strip accents (e.g. "Taginé" -> "tagine", "Café" -> "cafe")
  const normalize = useCallback(
    (text: string) =>
      text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    [],
  );

  // Search results
  const searchResults = useMemo(() => {
    if (!searchQuery || searchQuery.length < 2) return [];
    const q = normalize(searchQuery);
    return allItems
      .filter((item) => {
        const name = normalize(item.name || '');
        const nameEn = normalize(item.name_en || '');
        const desc = normalize(item.description || '');
        return name.includes(q) || nameEn.includes(q) || desc.includes(q);
      })
      .slice(0, 8)
      .map((item) => withLiveAvailability(item, availabilityOverride));
  }, [allItems, searchQuery, normalize, availabilityOverride]);

  // - Handlers -

  // D5: une table prouvee par le QR scanne (jeton signe) ne se remplace pas a
  // la main : le selecteur n'est propose que sans jeton, et un choix manuel
  // n'en porte jamais (le panier n'envoie pas de commande sur place sans lui).
  const tableToken = tableNum ? readScannedTableToken(tenant.slug) : null;
  const canPickTable = !tableToken;

  const handleTableSelect = (table: Table) => {
    if (readScannedTableToken(tenant.slug)) return;
    saveScannedTable(tenant.slug, table.table_number);
    toast({
      title: t('tableSelected'),
      description: t('seatedAtTable', { table: table.table_number }),
    });
  };

  const handleMenuChange = (slug: string) => {
    setActiveMenuSlug(slug);
    setActiveSubMenuId(null);
    // Auto-sync venue when the selected menu is bound to one.
    // Prevents a stale venue filter when the venue tabs row is hidden.
    const next = menus.find((m) => m.slug === slug);
    if (next?.venue_id) setActiveVenueId(next.venue_id);
  };

  // Hide the venue-tabs row when the menu-tabs row already covers venues.
  // Rule: if every carte is bound to a venue (menu.venue_id IS NOT NULL),
  // picking a carte implicitly picks its venue, so showing both rows is
  // a redundant duplication (see CONTEXT.md section "Venue/Carte UI rule").
  const hideVenueRow =
    !!seatedVenueId || (filteredMenus.length > 1 && filteredMenus.every((m) => !!m.venue_id));

  // Hide the menu-tabs row when the user entered via a specific carte URL
  // (?menu=slug). They already chose a carte - showing all the other cartes
  // again is navigation noise. A back link to the cartes list is offered
  // instead via the header back button.
  // A ?menu= of another space (seated guest) is ignored: the tabs stay.
  const hideMenuTabsRow =
    filteredMenus.some((m) => m.slug === initialMenuSlug) && filteredMenus.length > 1;

  // - Render prep -
  const headerVenueLabel = activeVenueId
    ? (venues.find((v) => v.id === activeVenueId)?.name ?? null)
    : null;
  const headerSubtitle = [tableNum ? t('tableLabel', { num: tableNum }) : null, headerVenueLabel]
    .filter(Boolean)
    .join(' - ');

  const toggleSearch = () => {
    setShowSearch((s) => !s);
    setSearchQuery('');
  };

  const canSwitchMenu = filteredMenus.length > 1 || (venues.length > 1 && !seatedVenueId);

  return {
    t,
    lang,
    router,
    resolveAndFormatPrice,
    selectedItem,
    setSelectedItem,
    isTablePickerOpen,
    setIsTablePickerOpen,
    canPickTable,
    searchQuery,
    setSearchQuery,
    showSearch,
    toggleSearch,
    activeSubMenuId,
    setActiveSubMenuId,
    activeVenueId,
    setActiveVenueId,
    availabilityOverride,
    activeCategoryId,
    setActiveCategoryId,
    isMenuSheetOpen,
    setIsMenuSheetOpen,
    filteredMenus,
    activeMenu,
    activeMenuSlug,
    menuFilteredByCategory,
    searchResults,
    handleTableSelect,
    handleMenuChange,
    hideVenueRow,
    hideMenuTabsRow,
    headerSubtitle,
    canSwitchMenu,
  };
}

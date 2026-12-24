'use client';

import CategoryNav from '@/components/tenant/CategoryNav';
import TablePicker from '@/components/tenant/TablePicker';
import { TableOccupiedNotice } from '@/components/tenant/TableOccupiedNotice';
import { ClosedNowNotice } from '@/components/tenant/ClosedNowNotice';
import ItemDetailSheet from '@/components/tenant/ItemDetailSheet';
import {
  useClientMenuDetail,
  type ClientMenuDetailPageProps,
} from '@/components/tenant/client-menu-detail/useClientMenuDetail';
import MenuDetailHeader from '@/components/tenant/client-menu-detail/MenuDetailHeader';
import MenuSearchResults from '@/components/tenant/client-menu-detail/MenuSearchResults';
import SubMenuTabs from '@/components/tenant/client-menu-detail/SubMenuTabs';
import MenuItemsList from '@/components/tenant/client-menu-detail/MenuItemsList';
import MenuSelectionSheet from '@/components/tenant/client-menu-detail/MenuSelectionSheet';
import { withLiveAvailability } from '@/components/tenant/client-menu-detail/useAvailabilityOverride';
import { STICKY_TITLE_ID } from '@/components/tenant/category-scroll-spy';
import { getTranslatedContent } from '@/lib/utils/translate';
import { useStorefrontHref } from '@/lib/storefront-href';

// - Component -

export default function ClientMenuDetailPage(props: ClientMenuDetailPageProps) {
  const { tenant, venues, transversalMenus = [], zones, tables } = props;
  const href = useStorefrontHref(tenant.slug);

  const {
    lang,
    router,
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
  } = useClientMenuDetail(props);

  // Chips must map 1:1 to the rendered sections: MenuItemsList only renders a
  // <section id="cat-..."> for categories that have items, so a chip for an
  // empty category would scroll to a non-existent anchor (title updates, list
  // never moves). Derive the nav from the same list, keeping only non-empty.
  const navCategories = menuFilteredByCategory
    .filter((c) => c.items.length > 0)
    .map((c) => ({ id: c.id, name: getTranslatedContent(lang, c.name, c.name_en) }));

  // - Render -
  return (
    <div
      className="flex-1 w-full bg-white"
      style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* - HEADER - */}
      <MenuDetailHeader
        tenantName={tenant.name}
        headerSubtitle={headerSubtitle}
        canSwitchMenu={canSwitchMenu}
        showSearch={showSearch}
        searchQuery={searchQuery}
        onBack={() => router.push(href())}
        onOpenMenuSheet={() => setIsMenuSheetOpen(true)}
        onToggleSearch={toggleSearch}
        onSearchChange={(value) => setSearchQuery(value)}
        onClearSearch={() => setSearchQuery('')}
      >
        {/* - SEARCH RESULTS OVERLAY - */}
        {searchQuery.length >= 2 && (
          <MenuSearchResults
            searchQuery={searchQuery}
            searchResults={searchResults}
            lang={lang as 'fr' | 'en'}
            currency={tenant.currency}
            onSelectItem={(item) => {
              setSelectedItem(item);
              setSearchQuery('');
            }}
          />
        )}
      </MenuDetailHeader>

      {/* Soft warning if the scanned table already has an open session. */}
      <TableOccupiedNotice
        occupied={props.tableOccupied ?? false}
        tenantSlug={tenant.slug}
        tableNumber={props.initialTable}
      />

      <ClosedNowNotice isOpen={props.isOpen ?? true} />

      {/* - SUB-MENU TABS - */}
      {activeMenu &&
        ((activeMenu.children && activeMenu.children.length > 0) ||
          transversalMenus.length > 0) && (
          <SubMenuTabs
            activeMenu={activeMenu}
            transversalMenus={transversalMenus}
            activeSubMenuId={activeSubMenuId}
            lang={lang as 'fr' | 'en'}
            onSelectSubMenu={setActiveSubMenuId}
          />
        )}

      {/* - CATEGORY NAVIGATION (sticky breadcrumb) - */}
      {navCategories.length > 0 && (
        <CategoryNav
          categories={navCategories}
          topOffset={63}
          onActiveChange={setActiveCategoryId}
        />
      )}

      {/* Single sticky category title bar - reflects the active category (synced
          with the chips). Replaces per-section sticky headers, which overlapped
          and flashed the next title on short adjacent categories. */}
      {navCategories.length > 0 && (
        <div
          id={STICKY_TITLE_ID}
          className="sticky top-[111px] z-20 border-b border-[#EEEEEE] bg-white px-4 pt-4 pb-[14px]"
        >
          <h2 className="text-[20px] font-bold leading-[1.4] tracking-[-0.6px] text-[#1A1A1A]">
            {/* navCategories, pas menuFilteredByCategory: une categorie vide ne
                rend aucune section, donc l'annoncer ici afficherait un titre
                au-dessus des plats d'une AUTRE categorie. */}
            {(navCategories.find((c) => c.id === activeCategoryId) ?? navCategories[0]).name}
          </h2>
        </div>
      )}

      {/* - MENU ITEMS LIST - */}
      <MenuItemsList
        categories={menuFilteredByCategory}
        availabilityOverride={availabilityOverride}
        restaurantId={tenant.id}
        currency={tenant.currency}
        lang={lang as 'fr' | 'en'}
        onOpenDetail={setSelectedItem}
      />

      {/* - MODALS - */}
      {/* D5: proposee seulement sans table prouvee par le QR. */}
      {canPickTable && (
        <TablePicker
          isOpen={isTablePickerOpen}
          onClose={() => setIsTablePickerOpen(false)}
          onSelect={handleTableSelect}
          zones={zones}
          tables={tables}
        />
      )}

      <ItemDetailSheet
        item={selectedItem}
        // A flag, not a new item: a new item would reset the guest's quantity and notes.
        isSoldOut={
          !!selectedItem &&
          withLiveAvailability(selectedItem, availabilityOverride).is_available === false
        }
        isOpen={!!selectedItem}
        onClose={() => setSelectedItem(null)}
        restaurantId={tenant.id}
        currency={tenant.currency}
      />

      <MenuSelectionSheet
        isOpen={isMenuSheetOpen}
        onOpenChange={setIsMenuSheetOpen}
        filteredMenus={filteredMenus}
        hideMenuTabsRow={hideMenuTabsRow}
        activeMenuSlug={activeMenuSlug}
        onMenuChange={handleMenuChange}
        venues={venues}
        hideVenueRow={hideVenueRow}
        activeVenueId={activeVenueId}
        onSelectVenue={setActiveVenueId}
        onCloseSheet={() => setIsMenuSheetOpen(false)}
      />
    </div>
  );
}

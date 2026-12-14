import type { Category, Menu, Table, Venue, Zone } from '@/types/admin.types';

interface DefaultVenueInput {
  venues: Venue[];
  menus: Menu[];
  zones: Zone[];
  tables: Table[];
  venueSlug?: string;
  menuSlug?: string;
  tableNumber?: string | null;
  categories?: Category[];
  section?: string;
}

/** Cartes (parents) holding the section named by ?section=. */
export function menusWithSection(menus: Menu[], categories: Category[], section?: string): Menu[] {
  if (!section) return [];
  const name = decodeURIComponent(section).toLowerCase();
  const ids = new Set(
    categories.filter((c) => c.name.toLowerCase() === name).map((c) => c.menu_id),
  );
  return menus.filter((m) => ids.has(m.id) || m.children?.some((child) => ids.has(child.id)));
}

/**
 * Space shown before the customer picks one: the link's ?v=, else the space of
 * the carte opened on purpose (?menu=), else the space of the customer's table,
 * unless the section asked for (?section=) only exists in another space.
 * In-app links drop ?v=, so without the table a Lobby customer fell back to the
 * first carte of another space.
 */
export function resolveDefaultVenueId({
  venues,
  menus,
  zones,
  tables,
  venueSlug,
  menuSlug,
  tableNumber,
  categories = [],
  section,
}: DefaultVenueInput): string | null {
  const linked = venues.find((v) => v.slug === venueSlug)?.id;
  if (linked) return linked;

  const opened = menus.find((m) => m.slug === menuSlug);
  if (opened) return opened.venue_id ?? null;

  const zoneId = tables.find((t) => t.table_number === tableNumber)?.zone_id;
  const tableVenueId = zones.find((z) => z.id === zoneId)?.venue_id;
  // A space with no carte of its own must not filter the list down to nothing.
  if (!menus.some((m) => m.venue_id === tableVenueId)) return null;

  const holders = menusWithSection(menus, categories, section);
  if (holders.length && !holders.some((m) => !m.venue_id || m.venue_id === tableVenueId)) {
    return holders[0].venue_id ?? null;
  }
  return tableVenueId ?? null;
}

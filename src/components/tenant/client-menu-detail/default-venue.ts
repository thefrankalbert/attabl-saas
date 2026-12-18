import type { Category, Menu, Table, Venue, Zone } from '@/types/admin.types';

interface TableVenueInput {
  menus: Menu[];
  zones: Zone[];
  tables: Table[];
  tableNumber?: string | null;
}

interface DefaultVenueInput {
  venues: Venue[];
  menus: Menu[];
  venueSlug?: string;
  menuSlug?: string;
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
 * Space of a seated customer (table -> zone -> space), or null when the table
 * is unknown or its space has no carte of its own (the list must never be
 * filtered down to nothing). Zones and tables are those of ONE restaurant, so a
 * table code from another restaurant resolves to nothing.
 */
export function resolveTableVenueId({
  menus,
  zones,
  tables,
  tableNumber,
}: TableVenueInput): string | null {
  const zoneId = tables.find((t) => t.table_number === tableNumber)?.zone_id;
  const venueId = zones.find((z) => z.id === zoneId)?.venue_id;
  if (!venueId || !menus.some((m) => m.venue_id === venueId)) return null;
  return venueId;
}

/**
 * Cartes a customer of one space can order from: the space's own and the shared
 * ones (no space). A sub-carte follows its parent carte.
 */
export function menusForVenue(menus: Menu[], venueId: string): Menu[] {
  const byId = new Map(menus.map((m) => [m.id, m]));
  return menus.filter((m) => {
    const owner = (m.parent_menu_id && byId.get(m.parent_menu_id)) || m;
    return !owner.venue_id || owner.venue_id === venueId;
  });
}

/**
 * Space shown before the customer picks one: the link's ?v=, else the space of
 * the carte opened on purpose (?menu=). A seated customer is handled apart
 * (resolveTableVenueId): the table decides, nothing else.
 */
export function resolveDefaultVenueId({
  venues,
  menus,
  venueSlug,
  menuSlug,
}: DefaultVenueInput): string | null {
  const linked = venues.find((v) => v.slug === venueSlug)?.id;
  if (linked) return linked;

  return menus.find((m) => m.slug === menuSlug)?.venue_id ?? null;
}

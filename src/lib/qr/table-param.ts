type SearchParamValue = string | string[] | undefined;

/**
 * Table carried by a scanned QR url: `?table=` (what buildQRUrl writes) or the
 * legacy short `?t=`. Shared by every storefront entry a QR can open (the root
 * page and /menu) so a printed code attaches its table whichever path it uses.
 * A repeated param (`?table=A&table=B`) keeps the first value.
 */
export function resolveTableParam(params: {
  table?: SearchParamValue;
  t?: SearchParamValue;
}): string | undefined {
  const first = (value: SearchParamValue) => (Array.isArray(value) ? value[0] : value);
  return first(params.table) || first(params.t) || undefined;
}

/**
 * Keep the scanned table only if it is an ACTIVE table of the restaurant
 * (audit C-061: `?table=TAB-99` was shown and remembered for the visit).
 */
export function keepKnownTable(
  table: string | undefined,
  tables: ReadonlyArray<{ table_number: string; is_active?: boolean | null }>,
): string | undefined {
  if (!table) return undefined;
  return tables.some((t) => t.table_number === table && t.is_active !== false) ? table : undefined;
}

/**
 * Cookie mirroring the table a customer is seated at, written by the client next
 * to its localStorage copy (useScannedTable). The home page is rendered on the
 * server and cannot read localStorage: the cookie lets it show only the menus of
 * the table's space on an in-app link that dropped `?table=`. It is only ever
 * checked against the restaurant's own tables (keepKnownTable), never trusted.
 */
export function scannedTableCookieName(tenantSlug: string): string {
  return `attabl_${tenantSlug}_table`;
}

/**
 * Duree de vie d'une table scannee. Sans limite, un client revenu le
 * lendemain par un simple lien envoyait sa commande a la table de la veille
 * (audit du 2026-11-14). Six heures couvrent largement un repas.
 */
export const SCANNED_TABLE_TTL_MS = 6 * 60 * 60 * 1000;

/** Same shape as the server check (table-token.ts): 22 base64url characters. */
export const TABLE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { scannedTableCookieName } from '@/lib/qr/table-param';

const tableKey = (tenantSlug: string) => `attabl_${tenantSlug}_table`;

/**
 * Duree de vie d'une table scannee. Sans limite, un client revenu le
 * lendemain par un simple lien envoyait sa commande a la table de la veille
 * (audit du 2026-11-14). Six heures couvrent largement un repas.
 */
export const SCANNED_TABLE_TTL_MS = 6 * 60 * 60 * 1000;

interface StoredTable {
  table: string;
  at: number;
  /**
   * D5 (audit 2026-12-03): signed token of the table's QR (`?k=`), required by
   * the server for a dine-in order. Absent when the table was picked by hand.
   */
  token?: string;
}

/** Same shape as the server check (table-token.ts): 22 base64url characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

function writeTableCookie(tenantSlug: string, value: string | null) {
  const maxAge = value === null ? 0 : SCANNED_TABLE_TTL_MS / 1000;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${scannedTableCookieName(tenantSlug)}=${encodeURIComponent(value ?? '')}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

// In-tab listeners: the `storage` event only fires in OTHER tabs, so a write
// made here notifies the readers itself.
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Persist the customer's table for a tenant. The cart reads this key back when
 * the order is placed, so it is what attaches an order to its table.
 */
export function saveScannedTable(tenantSlug: string, tableNumber: string, token?: string | null) {
  try {
    const stored: StoredTable = { table: tableNumber, at: Date.now() };
    if (token && TOKEN_PATTERN.test(token)) stored.token = token;
    localStorage.setItem(tableKey(tenantSlug), JSON.stringify(stored));
    writeTableCookie(tenantSlug, tableNumber);
  } catch {
    // localStorage unavailable (private mode) - nothing to persist
  }
  listeners.forEach((listener) => listener());
}

/**
 * Forget the persisted table (the server said it does not exist, C-061): the
 * next order goes out as takeaway instead of failing again.
 */
export function clearScannedTable(tenantSlug: string) {
  try {
    localStorage.removeItem(tableKey(tenantSlug));
    writeTableCookie(tenantSlug, null);
  } catch {
    // localStorage unavailable - nothing to forget
  }
  listeners.forEach((listener) => listener());
}

/**
 * The persisted table for a tenant, read synchronously (e.g. at order time).
 * Returns null when the tenant is unknown, nothing is stored, the table is
 * older than SCANNED_TABLE_TTL_MS, or localStorage is unavailable.
 */
export function readScannedTable(
  tenantSlug: string | null,
  now: number = Date.now(),
): string | null {
  if (!tenantSlug) return null;
  let raw: string | null;
  try {
    raw = localStorage.getItem(tableKey(tenantSlug));
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Ancien format (numero en clair, ecrit avant la duree de vie): garde tel
    // quel, pour ne pas detacher de sa table un client deja assis.
    return raw;
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    typeof (parsed as StoredTable).table === 'string' &&
    typeof (parsed as StoredTable).at === 'number'
  ) {
    const { table, at } = parsed as StoredTable;
    return now - at <= SCANNED_TABLE_TTL_MS ? table : null;
  }
  // Valeur JSON qui n'est pas un objet (ex: un numero "12"): ancien format.
  return typeof parsed === 'number' || typeof parsed === 'string' ? String(parsed) : null;
}

/**
 * Signed QR token of the persisted table, or null (picked by hand, expired,
 * older format). Sent with the order: the server refuses dine-in without it.
 */
export function readScannedTableToken(
  tenantSlug: string | null,
  now: number = Date.now(),
): string | null {
  if (!tenantSlug || !readScannedTable(tenantSlug, now)) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(tableKey(tenantSlug)) ?? 'null') as unknown;
    const token = (parsed as StoredTable | null)?.token;
    return typeof token === 'string' && TOKEN_PATTERN.test(token) ? token : null;
  } catch {
    return null;
  }
}

/**
 * The table the customer sits at, for one tenant. A table carried by the scanned
 * URL (`initialTable`) is persisted on arrival; the hook returns the persisted
 * table and re-renders when it changes. Used by every storefront entry a QR can
 * open, so the root page and /menu attach the table the same way.
 */
export function useScannedTable(tenantSlug: string | null, initialTable?: string): string | null {
  const table = useSyncExternalStore(
    subscribe,
    () => readScannedTable(tenantSlug),
    () => null,
  );

  useEffect(() => {
    // The QR token travels next to the table in the scanned URL (`?k=`). An
    // in-app scan navigates to `?table=` alone after saving the token: keep it
    // when the table is the same one.
    if (tenantSlug && initialTable) {
      const fromUrl = new URLSearchParams(window.location.search).get('k');
      const kept =
        readScannedTable(tenantSlug) === initialTable ? readScannedTableToken(tenantSlug) : null;
      saveScannedTable(tenantSlug, initialTable, fromUrl ?? kept);
    }
  }, [tenantSlug, initialTable]);

  return table;
}

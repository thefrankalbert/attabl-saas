import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import { isTableTokenConfigured, verifyTableToken } from '@/lib/qr/table-token';

export type DineInTableProblem =
  | 'TABLE_REQUIRED'
  | 'UNKNOWN_TABLE'
  | 'TABLE_TOKEN_MISSING'
  | 'TABLE_TOKEN_INVALID'
  | 'TABLE_TOKEN_UNAVAILABLE';

/**
 * Audit C-009 / C-061 (owner decision 2026-11-12): an order "sur place" must
 * name a table that exists and is active in THIS restaurant. Before, anyone
 * could open the restaurant's address and send a dine-in ticket without a
 * table (or with `?table=TAB-99`) straight to the kitchen. ANY table sent is
 * checked, whatever the mode: a takeaway order carrying an invented table
 * would otherwise print that table on the kitchen ticket (security review
 * 2026-11-12). Takeaway, delivery and room service need no table.
 *
 * Audit 2026-12-03 (D5): a table number is guessable, so a dine-in order must
 * also carry the signed token of the table's QR (`?k=`, see table-token.ts),
 * for the table's current QR version. A QR printed before the signature carries
 * no token at all (TABLE_TOKEN_MISSING: the restaurant must reprint it), which
 * is told apart from a wrong or renewed token (TABLE_TOKEN_INVALID). Without
 * the signing secret no QR proof can be checked (TABLE_TOKEN_UNAVAILABLE):
 * failing closed is the only safe answer, takeaway keeps working.
 *
 * The token is checked for EVERY guest order that names a table, takeaway
 * included: a takeaway ticket must not print a table nobody proved (the route
 * then drops the table instead of refusing the order).
 *
 * Returns the problem instead of throwing, so the route can send a code the
 * storefront acts on (it forgets an unknown table and offers takeaway).
 */
export async function checkDineInTable(
  supabase: SupabaseClient,
  tenantId: string,
  serviceType: string,
  tableNumber: string | undefined,
  /**
   * Guest QR order: the signed token read from the QR (`?k=`). Omitted by the
   * cash desk, whose staff is authenticated and needs no proof of presence.
   */
  guestQr?: { token?: string | null },
): Promise<DineInTableProblem | null> {
  const table = tableNumber?.trim();
  if (!table) return serviceType === 'dine_in' ? 'TABLE_REQUIRED' : null;

  const { data, error } = await supabase
    .from('tables')
    .select('id, qr_version')
    .eq('tenant_id', tenantId)
    .eq('table_number', table)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw new ServiceError('Erreur de vérification de la table', 'INTERNAL', error);
  if (!data) return 'UNKNOWN_TABLE';
  if (!guestQr) return null;

  // Secret absent d'abord : aucune preuve n'est verifiable, avec ou sans jeton
  // (une seule trace Sentry, quel que soit le QR).
  if (!isTableTokenConfigured()) return 'TABLE_TOKEN_UNAVAILABLE';
  if (!guestQr.token) return 'TABLE_TOKEN_MISSING';
  const row = data as { id: string; qr_version: number | null };
  const valid = verifyTableToken(guestQr.token, {
    tenantId,
    tableId: row.id,
    version: row.qr_version ?? 1,
  });
  return valid ? null : 'TABLE_TOKEN_INVALID';
}

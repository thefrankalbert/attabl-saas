export interface AuditLogEntry {
  id: string;
  created_at: string;
  user_email: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
}

export const PAGE_SIZE = 25;

export const ENTITY_TYPES = [
  'order',
  'menu',
  'item',
  'category',
  'user',
  'permission',
  'setting',
  'ingredient',
  'coupon',
  'supplier',
] as const;

export const ACTIONS = ['create', 'update', 'delete'] as const;

/**
 * Lot 3 des roles : actions ecrites par la base (code du responsable, caisse).
 * Chacune a son libelle `auditLog.action_<nom>`.
 */
export const LOT3_ACTIONS = [
  'manager_override_granted',
  'manager_override_used',
  'manager_code_failed',
  'manager_code_locked',
  'manager_code_set',
  'manager_code_cleared',
  'cash_session_opened',
  'cash_counted',
  'cash_recount_requested',
  'cash_session_closed',
  'cash_float_changed',
] as const;

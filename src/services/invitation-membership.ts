import type { SupabaseClient } from '@supabase/supabase-js';

import { ServiceError } from './errors';
import { logger } from '@/lib/logger';

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Plafond de lecture de l'equipe d'un restaurant (bien au-dessus des forfaits),
 * egal au plafond `max_rows` que le depot suppose a PostgREST (1000, voir
 * menu-search.service.ts). La verification ne s'y fie pas: elle compare le
 * nombre exact de lignes au nombre recu (contre-audit 4).
 */
export const MAX_TEAM_ROWS = 1000;

/**
 * Code metier (B54, decision du proprietaire du 2026-11-24): l'adresse a ete
 * RETIREE de ce restaurant (ligne `admin_users` gardee avec `deleted_at`). Une
 * invitation ne la reactive jamais: elle est refusee, a la creation comme a
 * l'acceptation. Renvoye au client dans le champ `code` des routes.
 */
export const MEMBER_REMOVED = 'MEMBER_REMOVED';

export function memberRemovedError(message: string, cause?: unknown): ServiceError {
  return new ServiceError(message, 'CONFLICT', { reason: MEMBER_REMOVED, cause });
}

/**
 * Etat de l'adresse dans CE restaurant: membre vivant (`deleted_at` nul, actif
 * ou desactive), membre retire (`deleted_at` pose), ou inconnue.
 */
export async function membershipState(
  supabase: SupabaseClient,
  tenantId: string,
  email: string,
): Promise<'none' | 'active' | 'removed'> {
  // Comparaison sur l'adresse NORMALISEE des deux cotes (minuscules, sans
  // espaces autour), en memoire: aucun motif, donc aucun joker a echapper
  // (contre-audit 2). La colonne garde la casse saisie a l'inscription
  // ("Jean@X.com"); la normaliser en base demanderait une migration et
  // toucherait l'index unique (tenant_id, email). L'equipe d'un restaurant
  // est petite: lire ses adresses est borne et sur.
  const target = normalizeEmail(email);
  const { data, error, count } = await supabase
    .from('admin_users')
    .select('id, email, deleted_at', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .limit(MAX_TEAM_ROWS);
  if (error) {
    throw new ServiceError('Verification de l equipe impossible', 'INTERNAL', error);
  }
  // Contre-audit 3 et 4: une lecture partielle ne permet pas de conclure "non
  // retire". On ne suppose aucun plafond: le nombre EXACT de lignes est
  // compare au nombre recu. Ecart, nombre inconnu ou limite atteinte: refus
  // journalise.
  const received = (data ?? []).length;
  if (typeof count !== 'number' || count !== received || received >= MAX_TEAM_ROWS) {
    logger.error('Invitation: equipe lue en partie, membre retire non verifiable', {
      tenantId,
      total: count,
      recues: received,
    });
    throw new ServiceError(
      "Impossible de verifier l'equipe de ce restaurant. Contactez le support ATTABL.",
      'INTERNAL',
    );
  }
  const rows = (
    (data ?? []) as Array<{ id: string; email: string | null; deleted_at?: string | null }>
  ).filter((row) => normalizeEmail(row.email ?? '') === target);
  if (rows.some((row) => row.deleted_at == null)) return 'active';
  return rows.length > 0 ? 'removed' : 'none';
}

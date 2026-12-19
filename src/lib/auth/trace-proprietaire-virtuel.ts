import type { SupabaseClient } from '@supabase/supabase-js';

import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { recordPlatformAudit, type PlatformActor } from '@/services/platform-admin.service';

/**
 * Trace dans `platform_audit_log` de l'entree d'un super administrateur dans
 * un restaurant dont il n'est pas membre (proprietaire virtuel), QUEL QUE SOIT
 * le chemin : bouton de la console ou URL directe (audit L2-M1 du 2026-12-13).
 * Avant, seul le bouton de la console ecrivait une ligne.
 *
 * Une ligne par operateur, par restaurant, par voie et par heure, pas une par
 * requete : la ligne existante de l'heure en cours suffit.
 *   - `page` : ouverture d'une page de l'espace du restaurant (layout admin) ;
 *   - `action` : Server Action ou route API du restaurant (ecriture).
 *
 * Rend `true` si la trace existe (deja ecrite dans l'heure, ou ecrite
 * maintenant), `false` si le journal n'a pu etre lu ou ecrit. Ne leve jamais :
 * l'appelant decide. Une ecriture est REFUSEE sur `false` (audit bloquant), une
 * simple lecture de page continue (l'erreur est deja journalisee ici).
 */

export const ACTION_ACCES_PROPRIETAIRE_VIRTUEL = 'tenant_admin_access';
/** Une ligne au plus par heure, pour un meme operateur, restaurant et voie. */
export const PERIODE_TRACE_SECONDES = 60 * 60;

export type VoieAccesProprietaireVirtuel = 'page' | 'action';

export async function tracerAccesProprietaireVirtuel(
  acteur: PlatformActor,
  tenantId: string,
  voie: VoieAccesProprietaireVirtuel,
  options: { admin?: SupabaseClient; nowMs?: number } = {},
): Promise<boolean> {
  try {
    const admin = options.admin ?? createAdminClient();
    const depuis = new Date(
      (options.nowMs ?? Date.now()) - PERIODE_TRACE_SECONDES * 1000,
    ).toISOString();

    const { data, error } = await admin
      .from('platform_audit_log')
      .select('id')
      .eq('action', ACTION_ACCES_PROPRIETAIRE_VIRTUEL)
      .eq('actor_user_id', acteur.userId)
      .eq('tenant_id', tenantId)
      .eq('metadata->>voie', voie)
      .gte('created_at', depuis)
      .limit(1)
      .maybeSingle();
    if (error) {
      logger.error('platform_audit_log: lecture de la trace impossible', error, {
        tenantId,
        voie,
      });
      return false;
    }
    if (data) return true;

    return await recordPlatformAudit(admin, acteur, {
      action: ACTION_ACCES_PROPRIETAIRE_VIRTUEL,
      targetType: 'tenant',
      targetId: tenantId,
      tenantId,
      metadata: { voie },
    });
  } catch (err) {
    logger.error('platform_audit_log: trace du proprietaire virtuel impossible', err, {
      tenantId,
      voie,
    });
    return false;
  }
}

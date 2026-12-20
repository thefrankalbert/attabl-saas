import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

/**
 * Telemetrie d'activation : note la premiere tentative d'acces d'un restaurant
 * a une fonction de plan superieur. Sorti de FeatureUpgradeWall (veille lot 1
 * bis) : un composant n'instancie plus le client service_role.
 *
 * Service_role obligatoire : `claim_activation_event` n'est executable que par
 * lui (20260622150000_atomic_activation_event_claim.sql:34-35). `tenantId` vient
 * toujours d'une page serveur, resolu sous la garde du layout admin.
 * Meilleur effort : un echec est journalise, la page s'affiche quand meme.
 */
export async function recordActivationEvent(tenantId: string, eventKey: string): Promise<void> {
  try {
    // Atomic claim: merges into the live activation_events JSONB (|| server-side)
    // so other keys are preserved, and only sets the slot once. A raw .update()
    // here would overwrite the whole column and drop every other event key.
    await createAdminClient().rpc('claim_activation_event', {
      p_tenant_id: tenantId,
      p_event_key: eventKey,
    });
  } catch (err) {
    logger.warn('FeatureUpgradeWall: failed to record access event', { eventKey, tenantId, err });
  }
}

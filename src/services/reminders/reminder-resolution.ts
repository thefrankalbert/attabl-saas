import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';

/**
 * Un rappel de service encore ouvert apres 6 h (commande jamais marquee
 * servie) n'est plus reverifie: sa notification quitte la cloche, il reste
 * compte "non regle" dans les mesures. Borne la taille des lectures.
 */
export const STALE_AFTER_MIN = 360;
/** Taille des lots d'identifiants (une URL GET trop longue est refusee). */
const ID_BATCH = 200;

export const MINUTE = 60_000;
export const SERVICE_RULES = ['order_ready_not_served', 'order_not_started'] as const;

export async function inBatches<T>(ids: string[], run: (batch: string[]) => Promise<T[]>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH)
    out.push(...(await run(ids.slice(i, i + ID_BATCH))));
  return out;
}

/** Menage des rappels de service : ceux dont le probleme a disparu sont fermes. */
export function createReminderResolution(supabase: SupabaseClient) {
  async function deleteNotifications(ids: string[]) {
    await inBatches(ids, async (batch) => {
      const { error } = await supabase.from('notifications').delete().in('id', batch);
      if (error) logger.warn('Reminders: notification cleanup failed', { error });
      return [];
    });
  }

  /** Ferme les rappels de service dont le probleme a disparu, et retire leur notification. */
  async function resolveSettled(tenantIds: string[], now: Date): Promise<number> {
    const staleBefore = new Date(now.getTime() - STALE_AFTER_MIN * MINUTE).toISOString();

    // Trop vieux pour etre un probleme de service en cours: quitter la cloche.
    const stale = await inBatches(tenantIds, async (batch) => {
      const { data, error: sErr } = await supabase
        .from('reminders')
        .select('id, notification_id')
        .in('tenant_id', batch)
        .in('rule', [...SERVICE_RULES])
        .is('resolved_at', null)
        .not('notification_id', 'is', null)
        .lt('created_at', staleBefore);
      if (sErr) throw sErr;
      return data ?? [];
    });
    if (stale.length) {
      await deleteNotifications([...new Set(stale.map((r) => r.notification_id as string))]);
    }

    const open = await inBatches(tenantIds, async (batch) => {
      const { data, error } = await supabase
        .from('reminders')
        .select('id, rule, subject_key, notification_id')
        .in('tenant_id', batch)
        .in('rule', [...SERVICE_RULES])
        .is('resolved_at', null)
        .gte('created_at', staleBefore);
      if (error) throw error;
      return data ?? [];
    });
    if (!open.length) return 0;

    // Sujet = "<id de cuisine>" ou "<id de cuisine>@<ready_at>" (un nouveau
    // passage a "prete" est un nouveau sujet: l'ancien rappel est alors regle).
    // L'identifiant est `orders.kitchen_id`, jamais `orders.id` (lot 2, N1). Les
    // anciennes cles sur `orders.id` ont ete reprises au debut du passage.
    const orderIds = [...new Set(open.map((r) => (r.subject_key as string).split('@')[0]))];
    const orders = await inBatches(orderIds, async (batch) => {
      const { data, error: oErr } = await supabase
        .from('orders')
        .select('kitchen_id, status, ready_at')
        .in('kitchen_id', batch);
      if (oErr) throw oErr;
      return data ?? [];
    });
    const byId = new Map(orders.map((o) => [o.kitchen_id as string, o]));

    const settled = open.filter((r) => {
      const [id, readyAt] = (r.subject_key as string).split('@');
      const o = byId.get(id);
      if (!o) return true;
      if (r.rule === 'order_ready_not_served') {
        return o.status !== 'ready' || (readyAt !== undefined && o.ready_at !== readyAt);
      }
      return o.status !== 'pending' && o.status !== 'confirmed';
    });
    if (!settled.length) return 0;

    await inBatches(
      settled.map((r) => r.id as string),
      async (batch) => {
        const { error: uErr } = await supabase
          .from('reminders')
          .update({ resolved_at: now.toISOString() })
          .in('id', batch);
        if (uErr) throw uErr;
        return [];
      },
    );

    // Une notification groupee quitte la cloche quand TOUS ses sujets sont regles.
    const stillOpen = new Set(
      open.filter((r) => !settled.includes(r)).map((r) => r.notification_id as string | null),
    );
    const toRemove = [
      ...new Set(settled.map((r) => r.notification_id as string | null).filter(Boolean)),
    ].filter((id) => !stillOpen.has(id)) as string[];
    if (toRemove.length) await deleteNotifications(toRemove);
    return settled.length;
  }

  return { resolveSettled };
}

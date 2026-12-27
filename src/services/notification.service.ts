/**
 * Notification Service - Stock alert checks and email dispatch
 *
 * Uses createAdminClient() to bypass RLS since this may be triggered
 * from customer order context (not admin).
 */

import { createAdminClient } from '@/lib/supabase/admin';
import { createPushService } from '@/services/push.service';
import { sendStockAlertEmail } from '@/services/email.service';
import { loadPosteOverrides } from '@/lib/auth/member-rights';
import {
  getEffectiveLevels,
  getFailClosedLevels,
  toPermissionMap,
  toPostes,
} from '@/lib/permissions';
import { POSTE_CODES } from '@/types/permission.types';
import { logger } from '@/lib/logger';

interface StockAlertRow {
  id: string;
  name: string;
  unit: string;
  current_stock: number;
  min_stock_alert: number;
}

type AlertType = 'low_stock' | 'out_of_stock';

/** Seuils franchis par un produit : une rupture est aussi un stock bas. */
const crossedLevels = (i: StockAlertRow): AlertType[] =>
  i.current_stock <= 0
    ? ['low_stock', 'out_of_stock']
    : i.current_stock <= i.min_stock_alert
      ? ['low_stock']
      : [];

/**
 * Adresses de ceux qui gerent le stock : la meme regle que l'ecran et le serveur
 * (`inventory.edit` en entier : proprietaire, gerant et tout poste ou personne a
 * qui le restaurant l'a donne). Membres actifs et non supprimes seulement (B58).
 * Une erreur de lecture est journalisee et vaut "aucun destinataire".
 */
async function fetchStockManagerEmails(
  supabase: ReturnType<typeof createAdminClient>,
  tenantId: string,
): Promise<string[]> {
  const { data: members, error } = await supabase
    .from('admin_users')
    .select('email, postes, permission_overrides')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .is('deleted_at', null)
    .not('email', 'is', null);

  if (error) {
    logger.error('stock digest: failed to fetch members', { tenantId, error });
    return [];
  }

  const { overrides, failed } = await loadPosteOverrides(supabase, tenantId, POSTE_CODES);
  const emails = (members ?? []).flatMap((row) => {
    const member = {
      postes: toPostes(row.postes),
      permission_overrides: toPermissionMap(row.permission_overrides),
    };
    const levels = failed ? getFailClosedLevels(member) : getEffectiveLevels(member, overrides);
    return row.email && levels['inventory.edit'] === 'full' ? [row.email] : [];
  });
  return [...new Set(emails)];
}

/**
 * Previent dans l'application (et par push) au moment ou un produit PASSE sous
 * son seuil, puis en rupture. Une seule fois : la ligne de
 * `stock_alert_notifications` reste ouverte tant que le produit n'est pas
 * remonte, et sa remontee la referme. L'e-mail part a part, en un resume par jour
 * (sendDailyStockDigests).
 */
export async function checkAndNotifyLowStock(
  tenantId: string,
  ingredientId?: string,
): Promise<void> {
  const supabase = createAdminClient();

  // 1. Fetch active ingredients for the tenant.
  // The low/out comparison is column-vs-column (current_stock <= min_stock_alert),
  // which PostgREST cannot express in a filter, so we narrow in JS below.
  const activeIngredients = supabase
    .from('ingredients')
    .select('id, name, unit, current_stock, min_stock_alert')
    .eq('tenant_id', tenantId)
    .eq('is_active', true);
  const { data, error: ingError } = await (ingredientId
    ? activeIngredients.eq('id', ingredientId)
    : activeIngredients);

  if (ingError) {
    logger.error('checkAndNotifyLowStock: failed to fetch ingredients', {
      tenantId,
      error: ingError,
    });
    return;
  }
  const ingredients = (data ?? []) as StockAlertRow[];
  if (ingredients.length === 0) return;

  // 2. Alertes ouvertes. Une ligne sans destinataire = un seuil franchi ; une
  // ligne avec destinataires = un resume par e-mail deja parti.
  const openAlerts = supabase
    .from('stock_alert_notifications')
    .select('id, ingredient_id, alert_type')
    .eq('tenant_id', tenantId)
    .eq('sent_to', '{}');
  const { data: open, error: openError } = await (ingredientId
    ? openAlerts.eq('ingredient_id', ingredientId)
    : openAlerts);

  // Fail-safe: if the open alerts are unknown, skip this run rather than
  // risk repeating the same alerts.
  if (openError) {
    logger.error('checkAndNotifyLowStock: failed to fetch open alerts', {
      tenantId,
      error: openError,
    });
    return;
  }

  const levels = new Map(ingredients.map((i) => [i.id, crossedLevels(i)]));

  // 3. Produit remonte : l'alerte se referme, le prochain passage previendra.
  const recovered = (open ?? []).filter((a) => {
    const crossed = levels.get(a.ingredient_id);
    return crossed && !crossed.includes(a.alert_type as AlertType);
  });
  if (recovered.length > 0) {
    const { error } = await supabase
      .from('stock_alert_notifications')
      .delete()
      .eq('tenant_id', tenantId)
      .in(
        'id',
        recovered.map((a) => a.id),
      );
    if (error) {
      logger.error('checkAndNotifyLowStock: failed to close alerts', { tenantId, error });
    }
  }

  const alreadyOpen = new Set((open ?? []).map((a) => `${a.ingredient_id}|${a.alert_type}`));
  const newAlerts = ingredients.flatMap((i) =>
    crossedLevels(i)
      .filter((type) => !alreadyOpen.has(`${i.id}|${type}`))
      .map((type) => ({
        tenant_id: tenantId,
        ingredient_id: i.id,
        alert_type: type,
        sent_to: [] as string[],
      })),
  );
  if (newAlerts.length === 0) return;
  const toNotify = new Set(newAlerts.map((a) => a.ingredient_id));
  const itemsToNotify = ingredients.filter((i) => toNotify.has(i.id));

  const { data: tenant, error: tenantError } = await supabase
    .from('tenants')
    .select('slug')
    .eq('id', tenantId)
    .single();

  if (tenantError || !tenant) {
    logger.error('checkAndNotifyLowStock: failed to fetch tenant', {
      tenantId,
      error: tenantError,
    });
    return;
  }

  // 4. Ouvrir les alertes AVANT de prevenir : l'envoi du push prend du temps, et
  // une seconde vente pendant ce temps previendrait une deuxieme fois.
  const { error: openInsertError } = await supabase
    .from('stock_alert_notifications')
    .insert(newAlerts);
  if (openInsertError) {
    logger.error('checkAndNotifyLowStock: failed to open alerts', {
      tenantId,
      error: openInsertError,
    });
  }

  // 5. Create in-app notifications so NotificationCenter picks them up via realtime
  // Batched into a single INSERT to avoid N+1 round-trips
  const notifRows = itemsToNotify.map((ingredient) => ({
    tenant_id: tenantId,
    user_id: null,
    type: 'stock_alert',
    title: `${ingredient.current_stock <= 0 ? 'Rupture de stock' : 'Alerte stock'}: ${ingredient.name}`,
    body: `Stock bas: ${ingredient.current_stock} ${ingredient.unit} restant(s)`,
    // C-048 (mineur): l'alerte menait nulle part. Meme cible que l'alerte
    // "stock non deduit" (notifyDestockFailed).
    link: '/inventory',
    read: false,
  }));

  const { error: notifInsertError } = await supabase.from('notifications').insert(notifRows);
  if (notifInsertError) {
    logger.error('checkAndNotifyLowStock: failed to insert in-app notifications', {
      tenantId,
      error: notifInsertError,
    });
  }

  // 5bis. Push: reveiller les appareils.
  //
  // C'EST LE CAS QUI COMPTE LE PLUS. Un ingredient en rupture en plein service
  // est l'urgence type: la ligne dans l'application ne se voit que si quelqu'un
  // regarde l'ecran, et l'email arrive dans une boite que personne ne consulte
  // pendant un coup de feu. Sans push, l'alerte existait sans alerter.
  try {
    const premier = itemsToNotify[0];
    const titre =
      itemsToNotify.length === 1
        ? `${premier.current_stock <= 0 ? 'Rupture de stock' : 'Stock bas'} : ${premier.name}`
        : `Stock bas : ${itemsToNotify.length} articles`;
    const corps =
      itemsToNotify.length === 1
        ? `${premier.current_stock} ${premier.unit} restant(s)`
        : itemsToNotify
            .slice(0, 3)
            .map((i) => i.name)
            .join(', ') + (itemsToNotify.length > 3 ? '...' : '');

    await createPushService(supabase).envoyerAuxAppareilsDuTenant(tenantId, {
      titre,
      corps,
      // Un tag par alerte: deux notifications de meme tag se remplacent, et
      // sans `renotify` la seconde ne fait aucun bruit. Deux ingredients
      // differents ne doivent pas s'effacer l'un l'autre.
      tag: `stock-${Date.now()}`,
      url: '/inventory',
      slug: tenant.slug as string,
    });
  } catch (erreurPush) {
    // Une alerte de stock ne doit pas tomber parce qu'un push a echoue.
    logger.error('checkAndNotifyLowStock: envoi push impossible', { tenantId, erreurPush });
  }
}

const HOUR_MS = 60 * 60 * 1000;

/** Resume d'un restaurant. Rend vrai si l'e-mail est parti. */
async function sendStockDigest(
  supabase: ReturnType<typeof createAdminClient>,
  tenantId: string,
  lastCrossing: string,
  now: Date,
): Promise<boolean> {
  const { data: lastDigest, error: digestError } = await supabase
    .from('stock_alert_notifications')
    .select('sent_at')
    .eq('tenant_id', tenantId)
    .neq('sent_to', '{}')
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (digestError) throw digestError;
  if (lastDigest) {
    const last = Date.parse(lastDigest.sent_at);
    // Deja envoye aujourd'hui (tache relancee), ou rien de nouveau depuis.
    if (now.getTime() - last < 20 * HOUR_MS || Date.parse(lastCrossing) <= last) return false;
  }

  const [ingredients, tenant] = await Promise.all([
    supabase
      .from('ingredients')
      .select('id, name, unit, current_stock, min_stock_alert')
      .eq('tenant_id', tenantId)
      .eq('is_active', true),
    supabase.from('tenants').select('name, slug, is_active').eq('id', tenantId).single(),
  ]);
  if (ingredients.error) throw ingredients.error;
  if (tenant.error) throw tenant.error;
  const items = (ingredients.data as StockAlertRow[]).filter((i) => crossedLevels(i).length > 0);
  if (items.length === 0 || tenant.data.is_active === false) return false;

  const emails = await fetchStockManagerEmails(supabase, tenantId);
  if (emails.length === 0) return false;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';
  const sent = await sendStockAlertEmail(emails, {
    tenantName: tenant.data.name,
    items: items.map((i) => ({
      name: i.name,
      unit: i.unit,
      current_stock: i.current_stock,
      min_stock_alert: i.min_stock_alert,
      is_out: i.current_stock <= 0,
    })),
    dashboardUrl: `${appUrl}/sites/${tenant.data.slug}/admin/inventory`,
  });
  if (!sent) return false;

  const { error } = await supabase.from('stock_alert_notifications').insert(
    items.map((i) => ({
      tenant_id: tenantId,
      ingredient_id: i.id,
      alert_type: i.current_stock <= 0 ? 'out_of_stock' : 'low_stock',
      sent_to: emails,
    })),
  );
  if (error) logger.error('stock digest: failed to record the e-mail', { tenantId, error });
  return true;
}

/**
 * Un e-mail par restaurant et par jour au plus (tache planifiee), et seulement
 * si un produit a passe un seuil depuis le precedent : un stock bas qui dure ne
 * relance personne chaque matin. Un restaurant en echec n'arrete pas les autres.
 */
export async function sendDailyStockDigests(now: Date): Promise<{ sent: number; failed: number }> {
  const supabase = createAdminClient();
  // ponytail: 1000 lignes au plus par passage (limite PostgREST), les plus
  // recentes d'abord ; paginer si une semaine depasse 1000 seuils franchis.
  const { data, error } = await supabase
    .from('stock_alert_notifications')
    .select('tenant_id, sent_at')
    .eq('sent_to', '{}')
    .gte('sent_at', new Date(now.getTime() - 7 * 24 * HOUR_MS).toISOString())
    .order('sent_at', { ascending: false })
    .limit(1000);
  if (error) throw error;

  const lastCrossings = new Map<string, string>();
  for (const row of data ?? []) {
    if (!lastCrossings.has(row.tenant_id)) lastCrossings.set(row.tenant_id, row.sent_at);
  }

  const result = { sent: 0, failed: 0 };
  for (const [tenantId, lastCrossing] of lastCrossings) {
    try {
      if (await sendStockDigest(supabase, tenantId, lastCrossing, now)) result.sent += 1;
    } catch (err) {
      result.failed += 1;
      logger.error('stock digest failed for a restaurant', err, { tenantId });
    }
  }
  return result;
}

/**
 * Tell the restaurant that an order was served WITHOUT its ingredients being
 * deducted.
 *
 * Why this exists: the destock is deliberately non-blocking (an order must never
 * be refused because the stock engine stumbled): when the call fails (database
 * or network error - since 20261112150000 a short ingredient no longer refuses
 * it, the stock goes below zero instead), nothing is deducted. Until this
 * function existed, that outcome was written to the logs and to Sentry only - nobody in the
 * restaurant was told. The dish went out, the stock screen kept showing the old
 * figure, and the gap was discovered at the next physical count, with no way to
 * tell which order caused it. Written with `user_id: null`, so it reaches every
 * staff member of the restaurant, like the low-stock alert - the person holding
 * the phone during service is not always the owner.
 *
 * Never throws: it is itself the error path.
 */
/**
 * Title prefix used BOTH to write and to de-duplicate the warning, per kind:
 * a failed deduction (sale) and a failed restock (cancellation, case 26 of the
 * stock battery) are two different gaps, each told once.
 */
const STOCK_FAILED_WORDING = {
  destock: {
    prefix: 'Stock non déduit - commande',
    body: "Le stock de cette commande n'a pas pu être déduit. Vérifiez le stock à la main.",
  },
  restock: {
    prefix: 'Stock non remis - commande',
    body: "Commande annulée : ses ingrédients n'ont pas été remis en stock. Vérifiez le stock à la main.",
  },
} as const;

export async function notifyDestockFailed(params: {
  tenantId: string;
  orderId: string;
  kind?: keyof typeof STOCK_FAILED_WORDING;
}): Promise<void> {
  const { tenantId, orderId } = params;
  const wording = STOCK_FAILED_WORDING[params.kind ?? 'destock'];
  try {
    const supabase = createAdminClient();
    const { data: order } = await supabase
      .from('orders')
      .select('order_number')
      .eq('id', orderId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    const label = (order?.order_number as string | undefined) ?? orderId.slice(0, 8);

    // In a rush with one ingredient at zero, EVERY order fails to deduct: a row
    // per order would bury the notification centre and teach the staff to ignore
    // it. So: at most one UNACKNOWLEDGED warning per restaurant per 15 minutes.
    // Acknowledging it re-arms the alert - otherwise a second, unrelated failure
    // two minutes later would be swallowed in silence. Since 20261109210000
    // "read" is per person: the latest warning counts as acknowledged as soon as
    // ONE member has read it (a notification_reads row), or, for older rows,
    // when the legacy shared flag is set.
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    // Matched on the title prefix, not a new `type`: NotificationCenter maps
    // icons and colours over a CLOSED union of types, so an unknown one would
    // render blank. 'stock_alert' is already the right bucket.
    const { data: recent } = await supabase
      .from('notifications')
      .select('id, read, notification_reads(user_id)')
      .eq('tenant_id', tenantId)
      .eq('type', 'stock_alert')
      .like('title', `${wording.prefix}%`)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1);
    const latest = recent?.[0] as
      { read?: boolean | null; notification_reads?: { user_id: string }[] | null } | undefined;
    if (latest && !latest.read && (latest.notification_reads?.length ?? 0) === 0) {
      logger.warn('notifyDestockFailed: déjà signalé récemment, pas de doublon', {
        tenantId,
        orderId,
      });
      return;
    }

    const { error } = await supabase.from('notifications').insert({
      tenant_id: tenantId,
      user_id: null,
      type: 'stock_alert',
      title: `${wording.prefix} ${label}`,
      body: wording.body,
      // /inventory, NOT /stock-history: a deduction that FAILED has, by
      // definition, no line in the history - sending the owner there would show
      // them nothing. The actionable screen is the stock itself.
      link: '/inventory',
      read: false,
    });
    if (error) {
      logger.error('notifyDestockFailed: insert notification impossible', {
        tenantId,
        orderId,
        error,
      });
    }
  } catch (err) {
    logger.error('notifyDestockFailed: echec', { tenantId, orderId, err });
  }
}

/**
 * La tache de nuit a deduit des ventes oubliees : le dire, sinon le restaurant
 * prevenu la veille corrige a la main et la sortie est retiree deux fois.
 */
export async function notifyDestockRecovered(tenantId: string, count: number): Promise<void> {
  const ventes =
    count === 1 ? "1 vente n'avait pas été déduite" : `${count} ventes n'avaient pas été déduites`;
  const { error } = await createAdminClient()
    .from('notifications')
    .insert({
      tenant_id: tenantId,
      user_id: null,
      type: 'stock_alert',
      title: 'Stock rattrapé cette nuit',
      body: `${ventes}, c'est fait cette nuit : ne corrigez pas à la main.`,
      link: '/stock-history',
      read: false,
    });
  if (error) {
    logger.error('notifyDestockRecovered: insert notification impossible', {
      tenantId,
      count,
      error,
    });
  }
}

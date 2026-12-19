import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { getTranslations } from 'next-intl/server';
import {
  claimAndSendOrderEmail,
  claimEvent,
  determineOrderEventKey,
} from '@/services/trigger-emails.service';
import { createPushService } from '@/services/push.service';
import { loadOrderPushAudience } from '@/services/order-push-audience';
import { ORDERS_AWAITING_VALIDATION_PATH, ORDERS_PATH } from '@/lib/auth/order-landing-path';

// Fallback translations for API routes where locale may not be resolved
export const FALLBACK_ERRORS: Record<string, string> = {
  rateLimited: 'Trop de requêtes. Réessayez plus tard.',
  tenantNotIdentified: 'Tenant non identifié',
  invalidRequestBody: 'Corps de requête invalide',
  invalidOrderData: 'Données de commande invalides',
  tableRequired:
    'Pour manger sur place, scannez le QR de votre table. Sinon, commandez à emporter.',
  unknownTable:
    "Cette table n'existe pas dans ce restaurant. Scannez le QR de votre table ou commandez à emporter.",
  tableTokenMissing: 'Ce QR doit être réimprime par le restaurant. Appelez un serveur.',
  tableTokenInvalid:
    "Ce QR code n'est plus valide. Scannez le QR pose sur votre table, ou commandez à emporter.",
  tableTokenUnavailable:
    'Commande à table indisponible pour le moment, appelez un serveur. Vous pouvez commander à emporter.',
  tenantConfigNotFound: 'Configuration du restaurant non trouvee',
  invalidCoupon: 'Coupon invalide',
  couponUnavailable:
    'Réservation du code promo indisponible pour le moment. Réessayez dans un instant.',
  orderSuccess: 'Commande envoyée avec succès',
  serverError: 'Erreur serveur',
  connectionError: 'Erreur de connexion',
};

export async function getT(): Promise<(key: string) => string> {
  try {
    return await getTranslations('errors');
  } catch {
    return (key: string) => FALLBACK_ERRORS[key] || key;
  }
}

/**
 * Chemin de la page des commandes DANS l'espace admin, sans prefixe.
 *
 * Le centre de notifications le prefixe lui-meme (`basePath` dans
 * `NotificationCenter.tsx`), et le service worker fait de meme a partir du slug:
 * selon que le personnel s'est connecte sur `attabl.com` ou sur
 * `<slug>.attabl.com`, la meme page n'a pas le meme chemin. Un chemin ecrit en
 * dur comme `/admin/orders` ouvrait une 404 pour le personnel connecte par le
 * domaine principal - `src/app/admin/orders` n'existe pas.
 */
const CHEMIN_COMMANDES = ORDERS_PATH;

/** Longueur gardee pour une etiquette de table. */
const MAX_ETIQUETTE_TABLE = 12;

/**
 * Assainit le numero de table avant de le mettre dans une alerte du personnel.
 *
 * `tableNumber` est une chaine LIBRE de 50 caracteres, envoyee dans le corps de
 * la requete par un convive qui n'est pas authentifie. Elle atterrissait telle
 * quelle dans le titre. Promue en notification systeme qui reveille l'appareil,
 * elle devient un message que n'importe qui peut afficher sur la tablette du
 * comptoir ("urgence: appelez le 70..."), devant du personnel qui fait
 * confiance a cet ecran.
 *
 * On ne resout pas l'etiquette contre la table `tables`: les commandes a
 * emporter, en chambre et au comptoir n'ont pas de ligne, et le titre
 * deviendrait generique pour elles - une perte d'information.
 */
export function titreNouvelleCommande(
  tableNumber: string | undefined,
  awaitingValidation = false,
): string {
  const propre = (tableNumber ?? '')
    .replace(/[^\p{L}\p{N} .-]/gu, '')
    .trim()
    .slice(0, MAX_ETIQUETTE_TABLE)
    .trim();
  // S2: une commande qui attend un serveur ne se prepare pas encore, son titre
  // le dit (meme langue que l'alerte "Nouvelle commande", ecrite en base).
  const base = awaitingValidation ? 'Commande a valider' : 'Nouvelle commande';
  return propre.length > 0 ? `${base} - Table ${propre}` : base;
}

// 9. Notification aux equipes du restaurant: ligne dans l'application ET push.
// Programmees via after() pour que Vercel les execute apres la reponse au lieu
// de courir contre une promesse abandonnee.
//
// LA NOTIFICATION DANS L'APPLICATION NE SUFFIT PAS. La ligne `notifications`
// n'est vue que si quelqu'un regarde l'ecran, application ouverte. Une tablette
// en veille au comptoir ne montre rien. Le push, lui, reveille l'appareil.
//
// Les deux partent du meme endroit et portent le meme texte: deux sources
// divergentes finiraient par annoncer deux choses differentes pour une seule
// commande.
export function scheduleOrderNotification(
  adminSupabase: SupabaseClient,
  params: {
    tenantId: string;
    tenantSlug: string;
    tableNumber: string | undefined;
    itemsCount: number;
    orderId: string;
    /** S2: la commande attend la validation d'un serveur. */
    awaitingValidation?: boolean;
  },
): void {
  const { tenantId, tenantSlug, tableNumber, itemsCount, orderId } = params;
  const awaitingValidation = params.awaitingValidation === true;
  const titre = titreNouvelleCommande(tableNumber, awaitingValidation);
  // Une commande a valider est invisible a l'ecran cuisine: l'alerte mene a la
  // page Commandes, la ou se trouve le panneau de validation.
  const lien = awaitingValidation ? ORDERS_AWAITING_VALIDATION_PATH : CHEMIN_COMMANDES;
  // Lot 2 des roles (C.6) : AUCUN montant. La ligne est commune a tout le
  // restaurant et le push arrive sur l'ecran verrouille d'un poste de cuisine.
  const corps = `${itemsCount} article${itemsCount > 1 ? 's' : ''}`;

  after(async () => {
    const { error: notifError } = await adminSupabase.from('notifications').insert({
      tenant_id: tenantId,
      user_id: null, // broadcast to all tenant admins
      type: 'info',
      title: titre,
      body: corps,
      link: lien,
    });
    if (notifError) {
      logger.error('Failed to create order notification', notifError, {
        tenantId,
        orderId,
      });
    }

    try {
      // L'etiquette porte l'identifiant de CUISINE, jamais `orders.id` : celui-ci
      // ouvre les montants au convive, et l'étiquette est lisible sur l'appareil.
      const { data: commande } = await adminSupabase
        .from('orders')
        .select('kitchen_id')
        .eq('id', orderId)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      const kitchenId = (commande as { kitchen_id?: string } | null)?.kitchen_id;
      if (!kitchenId) {
        // Sans identifiant de cuisine (migration L2-A absente, commande
        // supprimee entre-temps), aucun push ne part : cela doit se voir.
        logger.warn('Order push skipped: no kitchen id', { tenantId });
        return;
      }

      // Seulement les membres qui peuvent VOIR la commande, et chacun vers la
      // page qu'il peut ouvrir (un poste de cuisine n'a plus la page Commandes).
      const audience = await loadOrderPushAudience(adminSupabase, tenantId);
      const push = createPushService(adminSupabase);
      for (const [url, membres] of audience) {
        // Commande a valider: seuls ceux qui ouvrent la page Commandes peuvent
        // la valider; la cuisine et la salle ne la voient pas encore.
        if (awaitingValidation && url !== ORDERS_PATH) continue;
        // Un `try` par groupe : l'echec d'un groupe (la caisse) ne prive pas
        // le suivant (la cuisine) de son alerte.
        try {
          await push.envoyerAuxAppareilsDuTenant(
            tenantId,
            {
              titre,
              corps,
              // UN TAG PAR COMMANDE, et c'est essentiel. Deux notifications de meme
              // tag se REMPLACENT, et sans `renotify` la seconde ne fait aucun bruit:
              // avec un tag commun, la table 7 effacait silencieusement la table 4, et
              // le personnel ne preparait qu'une commande sur deux en coup de feu -
              // exactement le defaut que ce push est cense corriger.
              tag: `commande-${kitchenId}`,
              url: awaitingValidation ? ORDERS_AWAITING_VALIDATION_PATH : url,
              slug: tenantSlug,
            },
            { membres },
          );
        } catch (erreurGroupe) {
          logger.error('Envoi push de nouvelle commande impossible pour un groupe', erreurGroupe, {
            tenantId,
            url,
          });
        }
      }
    } catch (erreurPush) {
      // Une commande ne doit jamais dependre d'une notification.
      logger.error('Envoi push de nouvelle commande impossible', erreurPush, {
        tenantId,
        orderId,
      });
    }
  });
}

// Cle `activation_events` posee une fois, a la premiere commande d'un CLIENT
// (cette route, jamais la caisse). Lue par "Premiers pas" du tableau de bord.
export const FIRST_GUEST_ORDER_EVENT = 'first_guest_order';

export function markFirstGuestOrder(adminSupabase: SupabaseClient, tenantId: string): void {
  after(async () => {
    try {
      await claimEvent(adminSupabase, tenantId, FIRST_GUEST_ORDER_EVENT);
    } catch (err) {
      logger.warn('First guest order marker failed (non-blocking)', { tenantId, err });
    }
  });
}

// 10. Behavioral email triggers (scheduled via after() so Vercel serverless
// guarantees the work runs after the response is sent, instead of racing
// a fire-and-forget promise that the platform may freeze/terminate).
export function scheduleTriggerEmails(
  adminSupabase: SupabaseClient,
  params: { tenantId: string; tenantSlug: string },
): void {
  const { tenantId, tenantSlug } = params;
  after(async () => {
    try {
      const [countResult, ownerResult, tenantExtResult] = await Promise.all([
        adminSupabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId),
        adminSupabase
          .from('admin_users')
          .select('email')
          .eq('tenant_id', tenantId)
          // Un seul proprietaire vivant par restaurant (index unique en base).
          .contains('postes', ['owner'])
          .is('deleted_at', null)
          .maybeSingle(),
        adminSupabase.from('tenants').select('name, activation_events').eq('id', tenantId).single(),
      ]);

      const ordersCount = countResult.count ?? 0;
      const adminEmail = ownerResult.data?.email;
      if (!adminEmail) return;

      const restaurantName = (tenantExtResult.data?.name as string | undefined) ?? tenantSlug;
      const activationEvents =
        (tenantExtResult.data?.activation_events as Record<string, string> | undefined) ?? {};
      const dashboardUrl = `https://${tenantSlug}.attabl.com/admin`;

      const eventKey = determineOrderEventKey({ ordersCount, activationEvents });
      if (eventKey) {
        // Desabonnement verifie, PUIS creneau reserve atomiquement, PUIS envoi.
        await claimAndSendOrderEmail(adminSupabase, eventKey, {
          tenantId,
          adminEmail,
          restaurantName,
          dashboardUrl,
        });
      }
    } catch (triggerErr) {
      logger.warn('Order trigger email check failed (non-blocking)', { err: triggerErr });
    }
  });
}

// 11. Auto-destock inventory: see ./schedule-destock.ts (shared with the POS
// channel, so the scheduling fix lands once for both).

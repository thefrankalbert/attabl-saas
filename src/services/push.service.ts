import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { journaliserConfigManquante } from '@/lib/config-manquante';
import { verifierEndpointPush } from '@/lib/push/endpoints-autorises';

/**
 * Envoi des notifications push aux appareils d'un restaurant.
 *
 * POURQUOI CE SERVICE EXISTE. Tout le circuit des notifications push etait
 * deja la - et il ne servait a rien. Mesure du 2026-11-08: le navigateur
 * s'abonnait, la route ecrivait l'abonnement en base, le service worker savait
 * afficher la notification, et PERSONNE, nulle part, n'envoyait jamais ce
 * `push`. Un restaurateur pouvait activer les notifications, voir le bouton
 * passer a "activees", et ne jamais en recevoir une seule.
 *
 * CE QUE CA CHANGE EN SALLE. La notification dans l'application n'est visible
 * que si quelqu'un regarde l'ecran, application ouverte. Une tablette en veille
 * au comptoir ne montre rien. Le push reveille l'appareil.
 *
 * TROIS GARDES QUI NE SONT PAS DECORATIVES. Ce service est le premier code qui
 * LIT `push_subscriptions` et qui appelle les URL qui y sont stockees. Il arme
 * donc des defauts qui, tant que rien n'envoyait, ne produisaient rien:
 *
 *   1. APPARTENANCE. La policy RLS d'ecriture ne contraint que `user_id`, pas
 *      `tenant_id` (mesure en production le 2026-11-08). N'importe quel
 *      titulaire de compte pouvait donc inscrire son telephone sous le
 *      `tenant_id` d'un autre restaurant et recevoir ses commandes - table,
 *      articles, montant, soit son chiffre d'affaires en direct. On ne contacte
 *      donc QUE les membres vivants du restaurant, avec les criteres de la
 *      garde unifiee (`is_active`, pas de `deleted_at`). Cela ferme aussi le
 *      cas de l'employe retire: rien ne supprime ses abonnements, et son
 *      telephone personnel continuerait sinon de recevoir chaque commande.
 *   2. DESTINATION. L'`endpoint` est une URL que nous appelons nous-memes.
 *      Liste fermee de services de push (voir `endpoints-autorises.ts`).
 *   3. PLAFOND. Une commande declenche une requete sortante par appareil. Sans
 *      plafond ni concurrence bornee, un compte pouvait inscrire des centaines
 *      de lignes et faire payer autant de requetes a chaque commande.
 *
 * CE SERVICE EXIGE LE CLIENT service_role. La RLS n'autorise un utilisateur
 * qu'a lire SES propres abonnements; un envoi doit lire ceux de tous les
 * appareils du restaurant, et il part d'un contexte client (une commande
 * passee par un convive), donc hors session admin.
 */

/** Ce que le service worker sait afficher (voir `src/app/sw.ts`). */
interface ChargePush {
  /** Titre. Jamais une donnee personnelle d'un convive, jamais son texte brut. */
  titre: string;
  /** Corps. Meme regle. */
  corps: string;
  /**
   * Regroupement. Deux notifications de meme `tag` se REMPLACENT, et sans
   * `renotify` la seconde ne fait aucun bruit: un tag commun a toutes les
   * commandes ferait disparaitre la premiere en silence. Donner un tag PAR
   * evenement (par commande, par ingredient).
   */
  tag: string;
  /**
   * Alerte a traiter tout de suite (commande prete): le service worker fait
   * vibrer et sonner meme si une notification du meme tag est deja affichee,
   * et la laisse a l'ecran jusqu'a ce que le serveur la touche.
   */
  alerte?: boolean;
  /** Chemin dans l'espace admin, ex: /admin/orders. */
  url: string;
  /**
   * Identifiant du restaurant dans l'URL. Le service worker en a besoin: selon
   * que le personnel s'est connecte sur `attabl.com` ou sur
   * `<slug>.attabl.com`, la meme page admin n'a pas le meme chemin.
   */
  slug: string;
}

/**
 * Restreint l'envoi a certains membres (ids `admin_users`), par exemple le
 * serveur d'une table. Absent: tous les membres vivants du restaurant.
 */
interface DestinatairesPush {
  membres: string[];
}

interface ResultatEnvoiPush {
  envoyees: number;
  /** Abonnements REELLEMENT supprimes parce que l'appareil ne les reconnait plus. */
  expirees: number;
  echecs: number;
  /** Abonnements ignores: destination hors de la liste des services de push. */
  refuses: number;
  /**
   * Vrai quand rien n'a pu etre tente: cles VAPID absentes ou invalides, base
   * illisible, panne imprevue. Distingue "personne n'est abonne" d'une panne,
   * pour que le bouton de test ne renvoie pas vers une fausse cause (revue L012).
   */
  indisponible?: true;
}

export interface ServicePush {
  envoyerAuxAppareilsDuTenant(
    tenantId: string,
    charge: ChargePush,
    destinataires?: DestinatairesPush,
  ): Promise<ResultatEnvoiPush>;
}

const RESULTAT_VIDE: ResultatEnvoiPush = { envoyees: 0, expirees: 0, echecs: 0, refuses: 0 };
const RESULTAT_INDISPONIBLE: ResultatEnvoiPush = { ...RESULTAT_VIDE, indisponible: true };

/** Contact joignable si nos envois posent probleme: exigence du protocole VAPID. */
const SUJET_VAPID = 'mailto:contact@attabl.com';

/**
 * Codes qui signifient "cet abonnement n'existe plus": appareil reinitialise,
 * navigateur desinstalle, permission revoquee. Il faut SUPPRIMER la ligne.
 * Un 401/403 (cles changees) ou un 500 n'en fait PAS partie: supprimer
 * desabonnerait tout le monde a cause d'une rotation de clés ou d'un incident
 * chez Google, et personne ne s'en apercevrait.
 */
const CODES_ABONNEMENT_MORT = [404, 410];

/**
 * Taille des tranches des listes `in('id', ...)` des ecritures (B80, contre-audit
 * C1): l'URL envoyée a PostgREST ne doit pas grossir avec le nombre d'appareils.
 */
const TAILLE_PAGE = 100;
/**
 * Borne de securite haute par envoi (100 membres a 5 appareils, plafond tenu
 * en base par la migration 20261205190200). Atteinte, elle est journalisee.
 */
const MAX_APPAREILS_PAR_ENVOI = 500;
/** Requetes sortantes simultanees. */
const TAILLE_LOT = 10;
/** web-push n'arme aucun delai de garde: une socket qui pend tiendrait la fonction. */
const DELAI_RESEAU_MS = 10_000;

// Un seul nouvel essai, apres cette courte pause, sur une panne passagere.
// Accepte: si le premier envoi a abouti sans reponse, l'appareil peut recevoir
// la notification deux fois (doublon prefere a une alerte perdue).
const DELAI_REESSAI_MS = 300;

// Passager: coupure ou delai (aucun code), limitation (429) ou panne du service
// de push (5xx). Tout autre refus (401, 403, 404, 410...) est definitif.
function estPassager(code: number | undefined): boolean {
  return code === undefined || code === 429 || code >= 500;
}
/** Une alerte de service ne vaut plus rien le lendemain. */
const DUREE_DE_VIE_S = 1_800;

interface ClesVapid {
  publique: string;
  privee: string;
}

/** Longueurs imposees par le protocole, une fois decodees. */
const OCTETS_CLE_PUBLIQUE = 65;
const OCTETS_CLE_PRIVEE = 32;

function longueurDecodee(valeur: string): number {
  try {
    return Buffer.from(valeur, 'base64url').length;
  } catch {
    return -1;
  }
}

/**
 * Lit et VALIDE les cles. La validation compte: `setVapidDetails` leve
 * synchroniquement si une cle est mal formee (base64 avec `=`, cles inversees,
 * valeur tronquee au copier-coller). Sans ce controle, le service levait -
 * alors que sa documentation promettait le contraire - et le message d'erreur
 * ne disait nulle part que le FORMAT des cles etait en cause.
 */
function lireClesVapid(): ClesVapid | null {
  // La cle publique est publique par construction: le navigateur l'envoie au
  // service de push. La privee, non.
  const publique = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privee = process.env.VAPID_PRIVATE_KEY;
  if (!publique || !privee) return null;

  if (publique.includes('=') || privee.includes('=')) {
    logger.error('Clés VAPID invalides: elles doivent être en base64 URL-safe, sans caractère "="');
    return null;
  }
  const lPub = longueurDecodee(publique);
  const lPriv = longueurDecodee(privee);
  if (lPub !== OCTETS_CLE_PUBLIQUE || lPriv !== OCTETS_CLE_PRIVEE) {
    logger.error('Clés VAPID invalides: longueur inattendue une fois décodées', {
      octetsPublique: lPub,
      octetsPubliqueAttendus: OCTETS_CLE_PUBLIQUE,
      octetsPrivee: lPriv,
      octetsPriveeAttendus: OCTETS_CLE_PRIVEE,
      indice: 'clés inversées, valeur tronquée, ou mauvais format',
    });
    return null;
  }
  return { publique, privee };
}

interface LigneAbonnement {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

async function parLots<T>(elements: T[], taille: number, travail: (e: T) => Promise<void>) {
  for (let i = 0; i < elements.length; i += taille) {
    await Promise.all(elements.slice(i, i + taille).map(travail));
  }
}

export function createPushService(supabase: SupabaseClient): ServicePush {
  return {
    /**
     * Envoie une notification aux appareils des membres vivants d'un restaurant.
     *
     * Ne leve jamais - garantie tenue par le code, pas seulement annoncee:
     * l'appelant est toujours un effet de bord d'une action metier (une
     * commande, une alerte de stock) qui doit reussir sans lui.
     */
    async envoyerAuxAppareilsDuTenant(
      tenantId: string,
      charge: ChargePush,
      destinataires?: DestinatairesPush,
    ): Promise<ResultatEnvoiPush> {
      try {
        const cles = lireClesVapid();
        if (!cles) {
          journaliserConfigManquante('Push non configure ou clés invalides: aucun envoi', {
            tenantId,
          });
          return RESULTAT_INDISPONIBLE;
        }

        // 1. Les membres VIVANTS du restaurant. Memes criteres que la garde
        //    unifiee des pages admin (`resolve-admin-permission.ts`): un membre
        //    desactive ou supprime en douceur n'est plus destinataire.
        if (destinataires && destinataires.membres.length === 0) return RESULTAT_VIDE;
        let requeteMembres = supabase
          .from('admin_users')
          .select('user_id')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .is('deleted_at', null);
        if (destinataires) requeteMembres = requeteMembres.in('id', destinataires.membres);
        const { data: membres, error: erreurMembres } = await requeteMembres;

        if (erreurMembres) {
          logger.error('Lecture des membres du restaurant impossible', erreurMembres, { tenantId });
          return RESULTAT_INDISPONIBLE;
        }
        const idsMembres = [...new Set((membres ?? []).map((m) => m.user_id as string))];
        if (idsMembres.length === 0) return RESULTAT_VIDE;

        // 2. Leurs appareils, et seulement ceux de CE restaurant, en une seule
        //    lecture bornee. Pas de pagination: un envoi simultane rafraichit
        //    last_used_at et decalerait les pages (appareil saute ou lu deux fois).
        const { data, error } = await supabase
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('tenant_id', tenantId)
          .in('user_id', idsMembres)
          // Ordre deterministe: au-dela de la borne, les appareils les plus
          // recemment vus sont gardes.
          .order('last_used_at', { ascending: false })
          .order('id', { ascending: true })
          .limit(MAX_APPAREILS_PAR_ENVOI);

        if (error) {
          logger.error('Lecture des abonnements push impossible', error, { tenantId });
          return RESULTAT_INDISPONIBLE;
        }

        const toutes = (data ?? []) as LigneAbonnement[];
        if (toutes.length === 0) return RESULTAT_VIDE;
        if (toutes.length >= MAX_APPAREILS_PAR_ENVOI) {
          logger.warn(
            "Borne d'appareils push par envoi atteinte: certains n'ont pas été contactes",
            {
              tenantId,
              borne: MAX_APPAREILS_PAR_ENVOI,
            },
          );
        }

        // 3. Destinations: seuls les services de push connus sont appeles.
        const abonnements: LigneAbonnement[] = [];
        let refuses = 0;
        for (const abonnement of toutes) {
          const verdict = verifierEndpointPush(abonnement.endpoint);
          if (verdict.autorise) {
            abonnements.push(abonnement);
            continue;
          }
          refuses += 1;
          // On ne supprime PAS: c'est notre regle, pas un refus du service de
          // push. L'hote est journalise, seul moyen de reperer un hote
          // legitime qui manquerait a la liste.
          logger.warn('Abonnement push ignoré: destination non autorisée', {
            tenantId,
            raison: verdict.raison,
            hote: verdict.hote,
          });
        }
        if (abonnements.length === 0) return { ...RESULTAT_VIDE, refuses };

        const webpush = await import('web-push');
        webpush.setVapidDetails(SUJET_VAPID, cles.publique, cles.privee);

        // Le service worker lit ces noms-la, en anglais. Ne pas les traduire.
        const corpsChiffre = JSON.stringify({
          title: charge.titre,
          body: charge.corps,
          tag: charge.tag,
          url: charge.url,
          slug: charge.slug,
          alert: charge.alerte,
        });

        // @types/web-push est en retard sur la bibliotheque: `timeout`, `TTL` et
        // `urgency` sont bien geres (web-push-lib.js), mais absents des types.
        const options = {
          timeout: DELAI_RESEAU_MS,
          TTL: DUREE_DE_VIE_S,
          urgency: 'high',
        } as unknown as Parameters<typeof webpush.sendNotification>[2];

        const expirees: string[] = [];
        const reussies: string[] = [];
        let envoyees = 0;
        let echecs = 0;

        await parLots(abonnements, TAILLE_LOT, async (abonnement) => {
          try {
            const envoi = () =>
              webpush.sendNotification(
                {
                  endpoint: abonnement.endpoint,
                  keys: { p256dh: abonnement.p256dh, auth: abonnement.auth },
                },
                corpsChiffre,
                options,
              );
            try {
              await envoi();
            } catch (premiere) {
              if (!estPassager((premiere as { statusCode?: number }).statusCode)) throw premiere;
              await new Promise((resoudre) => setTimeout(resoudre, DELAI_REESSAI_MS));
              await envoi();
            }
            envoyees += 1;
            reussies.push(abonnement.id);
          } catch (erreur) {
            const code = (erreur as { statusCode?: number }).statusCode;
            if (code !== undefined && CODES_ABONNEMENT_MORT.includes(code)) {
              expirees.push(abonnement.id);
              return;
            }
            echecs += 1;
            // Pas l'endpoint dans le journal: c'est un identifiant d'appareil.
            logger.warn('Envoi push refuse par le service de push', { tenantId, code });
          }
        });

        // 3 bis. Un appareil joint avec succes est un appareil vivant: on
        //    rafraichit `last_used_at`, que la purge des abonnements inactifs
        //    (180 jours) lit. Un echec ici ne doit jamais gener l'envoi.
        if (reussies.length > 0) {
          try {
            const maintenant = new Date().toISOString();
            for (let i = 0; i < reussies.length; i += TAILLE_PAGE) {
              const { error: erreurMaj } = await supabase
                .from('push_subscriptions')
                .update({ last_used_at: maintenant })
                .eq('tenant_id', tenantId)
                .in('id', reussies.slice(i, i + TAILLE_PAGE));
              if (erreurMaj) {
                logger.warn('Rafraichissement de last_used_at impossible', {
                  tenantId,
                  code: erreurMaj.code,
                });
              }
            }
          } catch (erreurMaj) {
            logger.warn('Rafraichissement de last_used_at impossible', {
              tenantId,
              raison: erreurMaj instanceof Error ? erreurMaj.message : 'inconnue',
            });
          }
        }

        // 4. Nettoyage. On ne compte comme "expiree" que ce qui a VRAIMENT ete
        //    supprime: annoncer des suppressions qui n'ont pas eu lieu rendrait
        //    le compte rendu faux, et PostgREST ne leve rien sur un DELETE qui
        //    ne touche aucune ligne.
        let supprimees = 0;
        let nettoyageEnErreur = false;
        for (let i = 0; i < expirees.length; i += TAILLE_PAGE) {
          const tranche = expirees.slice(i, i + TAILLE_PAGE);
          const { count, error: erreurSuppression } = await supabase
            .from('push_subscriptions')
            .delete({ count: 'exact' })
            .eq('tenant_id', tenantId)
            .in('id', tranche);

          if (erreurSuppression) {
            nettoyageEnErreur = true;
            logger.error('Nettoyage des abonnements push expires impossible', erreurSuppression, {
              tenantId,
              aSupprimer: tranche.length,
            });
          } else {
            supprimees += count ?? 0;
          }
        }
        if (!nettoyageEnErreur && supprimees !== expirees.length) {
          logger.warn('Abonnements push expires partiellement nettoyes', {
            tenantId,
            attendus: expirees.length,
            supprimes: supprimees,
          });
        }

        logger.info('Envoi push', { tenantId, envoyees, expirees: supprimees, echecs, refuses });
        return { envoyees, expirees: supprimees, echecs, refuses };
      } catch (erreur) {
        // Filet de securite: aucune action metier ne doit tomber a cause d'une
        // notification, meme sur une panne imprevue de la bibliotheque.
        logger.error('Envoi push interrompu par une erreur inattendue', erreur, { tenantId });
        return RESULTAT_INDISPONIBLE;
      }
    },
  };
}

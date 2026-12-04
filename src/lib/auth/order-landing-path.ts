import { ORDERS_VIEW } from '@/lib/admin-roles';
import { meetsRequirement, type PermissionLevels } from '@/lib/permissions';

/** Chemin de la page des commandes dans l'espace admin, sans prefixe. */
export const ORDERS_PATH = '/orders';

/**
 * Lien d'une alerte "commande a valider" (contre-audit 2026-12-04, S2). Une
 * commande qui attend un serveur n'apparait PAS a l'ecran cuisine: l'alerte
 * mene a la page Commandes, ou se trouve le panneau de validation.
 */
export const ORDERS_AWAITING_VALIDATION_PATH = `${ORDERS_PATH}#a-valider`;

/**
 * Ou mener un membre depuis une alerte de commande (lot 2 des roles, decision
 * 3) : la page Commandes pour qui peut l'ouvrir, l'ecran cuisine pour un poste
 * de cuisine (il n'a plus la page Commandes), le service sinon. Partage par le
 * push et par la cloche : aucun lien ne mene a un refus.
 */
export function orderLandingPath(levels: PermissionLevels): string {
  if (meetsRequirement(levels, ORDERS_VIEW)) return ORDERS_PATH;
  if (levels['kitchen.track'] === 'full') return '/kitchen';
  return '/service';
}

/**
 * Un membre peut-il VOIR une commande qui vient d'arriver ? Les quatre droits
 * des politiques de lecture (L2-B) : argent, caisse, cuisine, salle (une
 * commande nouvelle n'a pas de serveur, la salle la voit 24 heures).
 */
export function canSeeNewOrder(levels: PermissionLevels): boolean {
  return (
    levels['reports.money'] === 'full' ||
    levels['orders.pay'] === 'full' ||
    levels['kitchen.track'] === 'full' ||
    levels['orders.take'] === 'full'
  );
}

/**
 * Page ouverte par une alerte de la cloche, selon les droits du membre.
 * - "Nouvelle commande" (ORDERS_PATH): la page propre au poste.
 * - "Commande a valider": la page Commandes pour qui peut l'ouvrir; les
 *   autres vont a leur page habituelle (jamais vers un refus).
 */
export function alertLandingPath(link: string, levels: PermissionLevels): string {
  if (link === ORDERS_PATH) return orderLandingPath(levels);
  if (link === ORDERS_AWAITING_VALIDATION_PATH && !meetsRequirement(levels, ORDERS_VIEW)) {
    return orderLandingPath(levels);
  }
  return link;
}

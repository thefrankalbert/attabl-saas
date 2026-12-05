import type { PermissionLevels, PermissionRequirement } from '@/lib/permissions';
import type { PermissionCode, PermissionLevel } from '@/types/permission.types';

/**
 * Autorite d'argent du lot 1, gardee pour les ARDOISES seulement (ouvrir,
 * solder) : les QUATRE droits ensemble, comme la garde de la base
 * `has_tenant_money_permission`. Depuis le lot 3, rembourser, offrir, annuler
 * et supprimer sont juges acte par acte (ci-dessous).
 */
export const MONEY_PERMISSIONS: readonly PermissionCode[] = [
  'orders.pay',
  'orders.refund',
  'orders.cancel',
  'orders.discount',
];

/**
 * Voir les commandes : qui en prend, qui les encaisse, qui lit l'argent.
 * Lot 2, decision 3 : chef, cuisinier et fabrication (`kitchen.track` seul)
 * perdent la page Commandes et gardent l'ecran cuisine.
 */
export const ORDERS_VIEW: PermissionRequirement = {
  anyOf: ['orders.take', 'orders.pay', 'reports.money'],
};

/** Ouvrir les rapports : ceux d'argent, ou ceux de la carte (sans montant). */
export const REPORTS_VIEW: PermissionRequirement = { anyOf: ['reports.money', 'reports.menu'] };

/** Faire avancer une commande (note, envoi d'un service, servir) : salle ou cuisine. */
export const ORDERS_ADVANCE: PermissionRequirement = { anyOf: ['orders.take', 'kitchen.track'] };

/** Statuts poses par la cuisine ou le bar : "Suivre en cuisine" (`kitchen.track`). */
const KITCHEN_STATUSES: readonly string[] = ['preparing', 'ready'];

/**
 * Droit exige pour poser un statut sur une commande ou sur une ligne de
 * commande. Une seule regle pour l'action, l'interface et la base (declencheur
 * `garder_statut_cuisine`) :
 *   - `cancelled` : `orders.cancel`, au moins borne (lot 3 : le niveau borne
 *     exige ensuite le code d'un responsable, juge par la base) ;
 *   - `preparing`, `ready` : `kitchen.track` (cahier des charges, section 5 :
 *     ni le caissier ni le serveur ne suivent en cuisine) ;
 *   - le reste (`pending`, `delivered`, `served`) : salle ou cuisine. Servir
 *     reste le geste du serveur, et l'ecran de cuisine garde son bouton
 *     "Termine" sur un ticket pret.
 */
export function orderStatusRequirement(status: string): PermissionRequirement {
  if (status === 'cancelled') return CANCEL_REQ;
  if (KITCHEN_STATUSES.includes(status)) return 'kitchen.track';
  return ORDERS_ADVANCE;
}

/**
 * Lot 3 : exigences par acte. Le niveau borne (`limited`) ouvre le geste AVEC
 * le code d'un responsable : la base consomme l'autorisation dans la meme
 * transaction (`annuler_commande`, `offrir_commande`, `record_refund`). Le
 * niveau entier n'a pas besoin de code.
 */
export const CANCEL_REQ: PermissionRequirement = { atLeastLimited: 'orders.cancel' };
export const DISCOUNT_REQ: PermissionRequirement = { atLeastLimited: 'orders.discount' };
export const REFUND_REQ: PermissionRequirement = { atLeastLimited: 'orders.refund' };
/** Encaisser : le niveau borne (serveur) encaisse le mobile money seulement. */
export const PAY_REQ: PermissionRequirement = { atLeastLimited: 'orders.pay' };

/**
 * Page Caisse : compter (`cash.count`), cloturer (`cash.close`), ou definir son
 * code de validation (un acte a valider en entier).
 */
export const CASH_REGISTER_PAGE: PermissionRequirement = {
  anyOf: ['cash.count', 'cash.close', 'orders.cancel', 'orders.discount', 'orders.refund'],
};

/** Acte validable par un responsable, nom court partage avec la base. */
export type ManagerAct = 'cancel' | 'discount' | 'refund';

/**
 * Comment un membre fait un acte : `direct` (droit entier), `code` (niveau
 * borne : il faut la validation d'un responsable), `none` (aucun droit : un
 * code ne donne jamais un droit "Non").
 */
export function actMode(levels: PermissionLevels, act: ManagerAct): 'direct' | 'code' | 'none' {
  const level: PermissionLevel | null = levels[`orders.${act}` as PermissionCode];
  if (level === 'full') return 'direct';
  if (level === 'limited') return 'code';
  return 'none';
}

/** Voir l'abonnement et les factures : le niveau borne du gerant suffit. */
export const BILLING_READ: PermissionRequirement = { atLeastLimited: 'billing.manage' };

/** Creer un plat ou importer une carte fixe aussi des prix : les deux droits. */
export const MENU_WITH_PRICE: readonly PermissionCode[] = ['menu.edit', 'menu.price'];

/**
 * Postes de service en salle : une commande saisie a la caisse par l'un d'eux
 * lui est affectee d'office (il sert la table).
 */
export const SERVICE_POSTES = ['waiter', 'bartender', 'crew'] as const;

import type { PermissionLevels } from '@/lib/permissions';

/**
 * Niveau de lecture de l'argent d'un membre (lot 2 des roles, section B.1 de
 * la conception). MIROIR des politiques SELECT de `orders` et `payments`
 * (migration L2-B) : meme ordre, memes droits, tous exiges en ENTIER
 * (`orders.pay` borne n'ouvre rien).
 *
 *   L1  `reports.money`                 tout l'historique
 *   L1c `orders.pay`                    la journee de service et les notes non soldees
 *   L2  `orders.take` ou `reports.own`  ses commandes (et les sans serveur, 24 h)
 *   L3  `kitchen.track`                 les deux vues de cuisine, aucun montant
 *   L4  rien
 *
 * Les ecrans s'en servent pour ne PAS emettre une requete que la base
 * refuserait ou amputerait : jamais un total partiel affiche comme un total.
 */
export type MoneyReadLevel = 'L1' | 'L1c' | 'L2' | 'L3' | 'L4';

export function moneyReadLevel(levels: PermissionLevels): MoneyReadLevel {
  if (levels['reports.money'] === 'full') return 'L1';
  if (levels['orders.pay'] === 'full') return 'L1c';
  if (levels['orders.take'] === 'full' || levels['reports.own'] === 'full') return 'L2';
  if (levels['kitchen.track'] === 'full') return 'L3';
  return 'L4';
}

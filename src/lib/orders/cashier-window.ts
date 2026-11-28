/**
 * Filtre explicite des listes de commandes d'un POSTE DE CAISSE (lot 2 des
 * roles, niveau L1c : `orders.pay` sans `reports.money`).
 *
 * MIROIR de la branche caisse de la politique SELECT de `orders` (migration
 * L2-B) : la journee de service en cours (creee, encaissee, ou dont le paiement
 * a change ou qui a ete annulee depuis son debut), plus les notes NON SOLDEES
 * de tout age. La politique reste le filet ; ce filtre dit la meme chose a la
 * requete, avec une borne CONNUE du planificateur.
 *
 * Pourquoi (ecart E3 de la phase A) : sans lui, la borne de la politique n'est
 * connue qu'a l'execution, le planificateur lit tout l'historique du restaurant
 * (50 011 lignes pour en rendre 1 623, mesure a 50 000 commandes). Avec lui,
 * chaque branche a son index (`idx_orders_tenant_paid`,
 * `idx_orders_tenant_caisse`, `idx_orders_non_soldees`, `created_at`).
 *
 * Les propres commandes anciennes du membre (`server_id`) ne sont pas dans
 * cette liste : elles sont dans "Mes ventes".
 *
 * `serviceDayStart` vient de la fonction `get_service_day_start` (jamais du
 * client de l'appelant) ; il est repasse par `Date` pour ne mettre dans le
 * filtre qu'un instant ISO, sans caractere reserve de PostgREST.
 */
export function cashierWindowFilter(serviceDayStart: string): string | null {
  const at = new Date(serviceDayStart);
  if (Number.isNaN(at.getTime())) return null;
  const iso = at.toISOString();
  return [
    `created_at.gte.${iso}`,
    `paid_at.gte.${iso}`,
    `caisse_at.gte.${iso}`,
    'and(or(payment_status.is.null,payment_status.in.(pending,partial)),status.neq.cancelled)',
  ].join(',');
}

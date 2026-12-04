/**
 * Registre central des moyens de paiement.
 *
 * Tous actifs en mode "declare" (decision D10, 2026-12-03): ATTABL n'enregistre
 * que le moyen utilise. La carte est encaissee sur le terminal du restaurant ;
 * Wave, Orange Money, MTN Money et Free Money arrivent sur le compte marchand du
 * restaurant, pas par ATTABL (aucun client provider, aucune route de webhook).
 * Un encaissement integre (Ligdicash) passera par un autre champ, pas ici.
 *
 * C'est l'unique source de verite: le formulaire de reglages tenant, la
 * validation de la Server Action et le defaut d'un nouveau tenant en derivent.
 */

export interface PaymentMethodMeta {
  /** Propose aux tenants et aux clients aujourd'hui. */
  active: boolean;
  /** Pays cibles (ISO-3166-1 alpha-2) pour les moyens mobile money. */
  countries?: readonly string[];
}

const PAYMENT_METHODS = {
  cash: { active: true },
  card: { active: true },
  wave: { active: true, countries: ['SN', 'CI'] },
  orange_money: { active: true, countries: ['SN', 'CI', 'ML', 'BF', 'CM'] },
  mtn_momo: { active: true, countries: ['CI', 'CM', 'BF', 'CG'] },
  free_money: { active: true, countries: ['SN'] },
} as const satisfies Record<string, PaymentMethodMeta>;

export type PaymentMethodId = keyof typeof PAYMENT_METHODS;

/** Tous les ids connus, y compris ceux inactifs (utile pour lire des commandes historiques). */
export const ALL_PAYMENT_METHOD_IDS = Object.keys(PAYMENT_METHODS) as PaymentMethodId[];

/** Moyens actuellement proposes (declares: on note comment le client a paye). */
export const ACTIVE_PAYMENT_METHOD_IDS = ALL_PAYMENT_METHOD_IDS.filter(
  (id) => PAYMENT_METHODS[id].active,
);

/** Moyens attribues par defaut a un nouveau tenant. */
export const DEFAULT_PAYMENT_METHODS: PaymentMethodId[] = [...ACTIVE_PAYMENT_METHOD_IDS];

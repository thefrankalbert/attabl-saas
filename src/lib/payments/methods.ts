/**
 * Registre central des moyens de paiement.
 *
 * Tous actifs en mode "declare" (decision D10, 2026-12-03): ATTABL n'execute
 * aucun paiement. La carte est encaissee sur le terminal du restaurant ;
 * Wave, Orange Money, Moov Money, MTN Money et Free Money se font sur le
 * telephone et arrivent sur le compte marchand du restaurant, pas par ATTABL
 * (aucun client provider, aucune route de webhook). La caisse note le moyen et,
 * hors especes, le numero de reference de la transaction (ordre 2026-12-05).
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
  moov_money: { active: true, countries: ['BF', 'CI', 'TG', 'BJ', 'ML', 'NE', 'TD', 'GA'] },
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

/**
 * Moyens "compte marchand" (lot 3 des roles, decision F.4) : un poste qui n'a
 * qu'un niveau borne d'"Encaisser" (le serveur) n'encaisse QUE ceux-ci, declares
 * (Wave, Orange Money, Moov Money, MTN, Free). Especes et carte sont refusees
 * par la base. MIROIR de `private.moyens_compte_marchand()` (migration
 * 20261205173000) : un test compare les deux.
 */
export const MERCHANT_METHOD_IDS: readonly PaymentMethodId[] = [
  'wave',
  'orange_money',
  'moov_money',
  'mtn_momo',
  'free_money',
];

/** Vrai si le moyen arrive sur le compte marchand du restaurant. */
export function isMerchantMethod(method: string): boolean {
  return (MERCHANT_METHOD_IDS as readonly string[]).includes(method);
}

/** Message unique du refus d'un moyen hors compte marchand pour un poste borne. */
export const MERCHANT_ONLY_MESSAGE =
  'Votre poste encaisse seulement le mobile money (Wave, Orange Money, Moov Money, MTN, Free). Pour les especes ou la carte, appelez le caissier.';

/**
 * Numero de reference de la transaction (ordre du proprietaire 2026-12-05).
 * Le paiement se fait hors d'ATTABL : le telephone (mobile money) ou le
 * terminal (carte) genere une reference, la caisse la recopie. Obligatoire pour
 * tout moyen sauf les especes. MIROIR de `record_tender` et de la contrainte
 * `payments_reference_format` (migration 20261205173000) : 4 a 64 caracteres,
 * lettres, chiffres et - _ / . apres retrait des espaces autour.
 */
export const PAYMENT_REFERENCE_PATTERN = /^[A-Za-z0-9._/-]{4,64}$/;

/** Vrai si le moyen exige le numero de reference de la transaction. */
export function requiresPaymentReference(method: string): boolean {
  return method !== 'cash';
}

/** Reference telle qu'elle sera enregistree (espaces autour retires). */
export function normalizePaymentReference(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

/** Vrai si la reference saisie a le format accepte par la base. */
export function isValidPaymentReference(raw: string | null | undefined): boolean {
  return PAYMENT_REFERENCE_PATTERN.test(normalizePaymentReference(raw));
}

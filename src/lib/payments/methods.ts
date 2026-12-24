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

import { normalizeCountry } from '@/lib/timezones';

export interface PaymentMethodMeta {
  /** Propose aux tenants et aux clients aujourd'hui. */
  active: boolean;
  /** Pays cibles (ISO-3166-1 alpha-2) pour les moyens mobile money. */
  countries?: readonly string[];
}

/*
 * Pays verifies le 2026-12-24. UEMOA (BF, BJ, CI, ML, NE, SN, TG) : liste BCEAO
 * des services de monnaie electronique au 28/02/2026
 * (bceao.int/fr/content/etablissements-de-monnaie-electronique). CM : Orange et
 * MTN (Financial Afrik, 08/10/2026), Wave (Osiris, 2026). TD : Moov (Tchadinfos,
 * 18/02/2026). GA : Moov (Financial Afrik, 27/11/2023). CG : MTN (Osiris).
 * Orange est absent du Niger : reseau vendu en 2019, devenu Zamani.
 */
const PAYMENT_METHODS = {
  cash: { active: true },
  card: { active: true },
  wave: { active: true, countries: ['SN', 'CI', 'ML', 'BF', 'NE', 'CM'] },
  orange_money: { active: true, countries: ['SN', 'CI', 'ML', 'BF', 'CM'] },
  moov_money: { active: true, countries: ['BF', 'CI', 'TG', 'BJ', 'ML', 'NE', 'TD', 'GA'] },
  mtn_momo: { active: true, countries: ['CI', 'CM', 'BJ', 'CG'] },
  free_money: { active: true, countries: ['SN'] },
} as const satisfies Record<string, PaymentMethodMeta>;

export type PaymentMethodId = keyof typeof PAYMENT_METHODS;

/** Tous les ids connus, y compris ceux inactifs (utile pour lire des commandes historiques). */
export const ALL_PAYMENT_METHOD_IDS = Object.keys(PAYMENT_METHODS) as PaymentMethodId[];

/** Moyens actuellement proposes (declares: on note comment le client a paye). */
export const ACTIVE_PAYMENT_METHOD_IDS = ALL_PAYMENT_METHOD_IDS.filter(
  (id) => PAYMENT_METHODS[id].active,
);

const VERIFIED_COUNTRIES: ReadonlySet<string> = new Set(
  Object.values<PaymentMethodMeta>(PAYMENT_METHODS).flatMap((meta) => meta.countries ?? []),
);

/**
 * Moyens proposes dans le pays du restaurant (`tenants.country`, un nom saisi
 * librement). Un pays absent, illisible ou non verifie ne retire RIEN : la
 * caisse ne doit jamais se retrouver sans le moyen dont elle a besoin. Filtre
 * d'affichage seulement : un paiement deja note reste valable et lisible.
 */
export function paymentMethodsForCountry(country: string | null | undefined): PaymentMethodId[] {
  const code = normalizeCountry(country ?? '');
  // "Congo" seul designe l'un ou l'autre Congo : trop ambigu pour retirer un moyen.
  const ambiguous = country?.trim().toUpperCase() === 'CONGO';
  if (ambiguous || !VERIFIED_COUNTRIES.has(code)) return ACTIVE_PAYMENT_METHOD_IDS;
  return ACTIVE_PAYMENT_METHOD_IDS.filter((id) => {
    const { countries }: PaymentMethodMeta = PAYMENT_METHODS[id];
    return !countries || countries.includes(code);
  });
}

/**
 * Pays a croire pour les moyens de paiement. Tant que l'inscription n'est pas
 * finie, `tenants.country` porte la valeur par defaut de la base ('Cameroun'),
 * pas une reponse du restaurant (meme regle que onboarding.state.ts).
 */
export function paymentCountryOf(tenant: {
  country?: string | null;
  onboarding_completed?: boolean | null;
}): string | null {
  return tenant.onboarding_completed ? (tenant.country ?? null) : null;
}

/** Moyens attribues par defaut a un nouveau tenant. */
export const DEFAULT_PAYMENT_METHODS: PaymentMethodId[] = [...ACTIVE_PAYMENT_METHOD_IDS];

/**
 * Moyens "compte marchand" (lot 3 des roles, decision F.4) : un poste qui n'a
 * qu'un niveau borne d'"Encaisser" (le serveur) n'encaisse QUE ceux-ci, declares
 * (Wave, Orange Money, Moov Money, MTN, Free). Especes et carte sont refusees
 * par la base. MIROIR de `private.moyens_compte_marchand()` (migration
 * 20261212120000) : un test compare les deux.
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
 * Le mobile money se paie hors d'ATTABL : le telephone genere une reference,
 * la caisse la recopie. Obligatoire pour le mobile money SEULEMENT. Decision du
 * proprietaire du 2026-12-12 ("on va connecter le service, que ce soit Stripe,
 * que ce soit notre service") : la carte ne demande aucune reference saisie a
 * la main, ni les especes. MIROIR de `record_tender` et de la contrainte
 * `payments_reference_format` (migration 20261212120000) : 4 a 64 caracteres,
 * lettres, chiffres et - _ / . apres retrait des espaces autour.
 */
export const PAYMENT_REFERENCE_PATTERN = /^[A-Za-z0-9._/-]{4,64}$/;

/** Vrai si le moyen exige le numero de reference : le mobile money seul. */
export function requiresPaymentReference(method: string): boolean {
  return isMerchantMethod(method);
}

/** Reference telle qu'elle sera enregistree : sans espaces, en majuscules. */
export function normalizePaymentReference(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Format releve sur les recus reels (ordre 2026-12-05-1935 et 1940). Controle
 * SOUPLE : il avertit, il ne bloque jamais (carte prepayee pas encore connue).
 * - Orange Money : "Trans id" MPaammjj.hhmm.nnnnnnnn (CI au lieu de MP si recu) ;
 * - Moov Money : "Ref" de 10 caracteres commencant par DC ;
 * - Wave : ID de la Transaction, T_ suivi de 16 caracteres.
 */
const PAYMENT_REFERENCE_HINTS: Partial<Record<PaymentMethodId, RegExp>> = {
  orange_money: /^(MP|CI)\d{6}\.\d{4}\.\d{8}$/,
  moov_money: /^DC[A-Z0-9]{8}$/,
  wave: /^T_[A-Z0-9]{16}$/,
};

/** Vrai si une reference saisie, non vide, s'ecarte du format connu du moyen. */
export function paymentReferenceLooksOff(method: string, raw: string | null | undefined): boolean {
  const value = normalizePaymentReference(raw);
  const pattern = PAYMENT_REFERENCE_HINTS[method as PaymentMethodId];
  return value !== '' && pattern !== undefined && !pattern.test(value);
}

/** Vrai si la reference saisie a le format accepte par la base. */
export function isValidPaymentReference(raw: string | null | undefined): boolean {
  return PAYMENT_REFERENCE_PATTERN.test(normalizePaymentReference(raw));
}

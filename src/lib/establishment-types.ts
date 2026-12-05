/**
 * Types d'etablissement proposes a l'onboarding et tailles d'equipe.
 * Donnees seules, sans Zod : importe par des composants client.
 */

export const ONBOARDING_ESTABLISHMENT_TYPES = [
  'restaurant',
  'hotel',
  'bar',
  'cafe',
  'fastfood',
  'street',
  'bakery',
  'dark_kitchen',
  'other',
] as const;
export type OnboardingEstablishmentType = (typeof ONBOARDING_ESTABLISHMENT_TYPES)[number];

/** Types qui n'ont aucun detail propre (ni option specifique, ni compteur). */
export const TYPES_SANS_DETAILS = ['street', 'bakery', 'dark_kitchen'] as const;

export function isTypeSansDetails(type: string | null | undefined): boolean {
  return (TYPES_SANS_DETAILS as readonly string[]).includes(type ?? '');
}

/** Cle i18n (espaces `onboarding` et `settings`) du libelle de chaque type. */
export const ESTABLISHMENT_TYPE_LABEL_KEY: Record<OnboardingEstablishmentType, string> = {
  restaurant: 'typeRestaurant',
  hotel: 'typeHotel',
  bar: 'typeBar',
  cafe: 'typeCafe',
  fastfood: 'typeFastfood',
  street: 'typeStreet',
  bakery: 'typeBakery',
  dark_kitchen: 'typeDarkKitchen',
  other: 'typeOther',
};

/** Taille de l'equipe, proprietaire compris. Meme liste que la contrainte en base. */
export const TEAM_SIZES = ['1-2', '3-7', '8+'] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];

/** Cle i18n (espaces `onboarding` et `settings`) du libelle de chaque tranche. */
export const TEAM_SIZE_LABEL_KEY: Record<TeamSize, string> = {
  '1-2': 'teamSize12',
  '3-7': 'teamSize37',
  '8+': 'teamSize8plus',
};

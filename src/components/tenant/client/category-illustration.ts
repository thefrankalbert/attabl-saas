/**
 * Bibliotheque d'illustrations isometriques d'ATTABL pour les categories
 * (public/category-icons/attabl). Le restaurant en choisit une (`icon` vaut
 * alors "art:<cle>"), ou envoie sa photo; sans choix ni photo, le nom decide.
 * L'ordre compte: le plus precis d'abord ("Attieke poisson" avant "poisson").
 */
const RULES = [
  [/attieke|garba/, 'attieke'],
  [/poisson|\bfish\b/, 'fish'],
  [/fruits? de mer|crustace|crevette|seafood/, 'seafood'],
  [/glace|sorbet|ice.?cream/, 'icecream'],
  [/dessert|sucre|patisserie|gateau|cake/, 'cake'],
  [/petit.?dej|breakfast|brunch/, 'breakfast'],
  [/entree|starter|samoussa|nem/, 'starter'],
  [/salade|salad/, 'salad'],
  [/soupe|soup|potage/, 'soup'],
  [/\bpates\b|pasta|spaghetti/, 'pasta'],
  [/pizza/, 'pizza'],
  [/burger/, 'burger'],
  [/sandwich|panini/, 'sandwich'],
  [/steak|boeuf|\bbeef\b/, 'steak'],
  [/brochette|grill|viande|meat/, 'skewers'],
  [/poulet|volaille|chicken/, 'chicken'],
  [/alloco|aloko|plantain|accompagnement|\bsides?\b/, 'plantain'],
  [/sauce/, 'sauce'],
  [/boissons? chaudes?|hot drinks?|\bcafe|coffee/, 'coffee'],
  [/\bthes?\b|infusion|\btea\b/, 'tea'],
  [/\bvins?\b|champagne|\bwine\b/, 'wine'],
  [/biere|beer/, 'beer'],
  [/cocktail/, 'cocktail'],
  [/\bjus\b|juice|bissap|gingembre|bouye|tamarin|boissons? fraiches?|fresh drinks?/, 'juice'],
  [/\bplats?\b|\briz\b|thieb|africain|\bmains?\b/, 'rice'],
] as const;

export type IllustrationKey = (typeof RULES)[number][1];

export const ILLUSTRATION_KEYS: readonly IllustrationKey[] = RULES.map(([, key]) => key);

const PREFIX = 'art:';

export function illustrationSrc(key: IllustrationKey): string {
  return `/category-icons/attabl/${key}.webp`;
}

export function illustrationIconValue(key: IllustrationKey): string {
  return `${PREFIX}${key}`;
}

export function pickedIllustration(icon: string | null | undefined): IllustrationKey | null {
  return ILLUSTRATION_KEYS.find((key) => illustrationIconValue(key) === icon) ?? null;
}

export function matchIllustration(name: string): IllustrationKey | null {
  const normalized = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return RULES.find(([pattern]) => pattern.test(normalized))?.[1] ?? null;
}

/** Choix du restaurant, sinon sa photo (null ici), sinon d'apres le nom. */
export function getCategoryIllustration(category: {
  icon?: string | null;
  section: string;
  coverUrl?: string | null;
}): string | null {
  const key =
    pickedIllustration(category.icon) ??
    (category.coverUrl ? null : matchIllustration(category.section));
  return key ? illustrationSrc(key) : null;
}

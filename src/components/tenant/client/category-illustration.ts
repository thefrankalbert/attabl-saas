/**
 * Bibliotheque d'illustrations isometriques d'ATTABL pour les categories
 * (public/category-icons/attabl). Le restaurant en choisit une (`icon` vaut
 * alors "art:<cle>"), ou envoie sa photo; sans choix ni photo, le nom decide.
 * L'ordre compte: le plus precis d'abord ("Attieke poisson" avant "poisson").
 */
const RULES = [
  [/foutou|foufou|fufu/, 'foutou'],
  [/riz gras|riz au gras|riz rouge|jollof/, 'rizgras'],
  [/yassa/, 'yassa'],
  [/\bmafe\b|maffe|sauce (a l')?arachides?|peanut (stew|sauce)/, 'mafe'],
  [/ndole/, 'ndole'],
  [/kedjenou/, 'kedjenou'],
  [/degue|thiakry/, 'degue'],
  [/attieke|garba/, 'attieke'],
  [/poisson|\bfish\b/, 'fish'],
  [/fruits? de mer|crustace|crevette|seafood/, 'seafood'],
  [/sushi|\bmakis?\b|japonais|japanese|\bpoke\b/, 'sushi'],
  [/\bwok\b|asiatique|\basian\b|chinois|chinese|nouilles?|noodles?|thai/, 'wok'],
  [/vegetarien|vegetarian|vegan|veggie|vegetal/, 'vegetarien'],
  [/enfants?|\bkids?\b|junior|children/, 'enfant'],
  [/formules?|menu du jour|plat du jour|combos?|set menus?|lunch/, 'formule'],
  [/bissap|bouye|tamarin/, 'juice'],
  [/gingembre|gnamakoudji|ginger/, 'gingembre'],
  [/\bthes?\s+glace|iced tea|ice tea/, 'tea'],
  [/\bcafes?\s+glace|iced coffee/, 'coffee'],
  [/boissons?\s+glace|iced drinks?/, 'boissons'],
  [/glace|sorbet|ice.?cream/, 'icecream'],
  [/crepes?|gaufres?|waffles?|pancakes?/, 'crepes'],
  [/viennoiseries?|croissant|boulangerie|pain au chocolat|bakery/, 'viennoiserie'],
  [/dessert|^\s*(le |les |du )?sucre(e|es|s)?\s*$|patisserie|gateau|cake/, 'cake'],
  [/petit.?dej|breakfast|brunch/, 'breakfast'],
  [/entree|starter|samoussa|\bnems?\b/, 'starter'],
  [/salade|salad/, 'salad'],
  [/soupe|soup|potage/, 'soup'],
  [/\bpates\b|pasta|spaghetti/, 'pasta'],
  [/pizza/, 'pizza'],
  [/burger/, 'burger'],
  [/hot.?dogs?/, 'hotdog'],
  [/tacos?|burrito|fajita|mexicain|mexican/, 'tacos'],
  [/chawarma|shawarma|kebab|doner|durum|\bwraps?\b/, 'chawarma'],
  [/sandwich|panini/, 'sandwich'],
  [/charcuterie|jambon|saucisson|cold cuts/, 'charcuterie'],
  [/fromages?|cheese/, 'fromage'],
  [/steak|boeuf|\bbeef\b/, 'steak'],
  [/brochettes?|skewers?/, 'skewers'],
  [/poulet|volaille|chicken/, 'chicken'],
  [/grillades?|\bgrill\b|barbecue|\bbbq\b|viande|meat/, 'skewers'],
  [/frites?|\bfries\b/, 'frites'],
  [/alloco|aloko|plantain|accompagnement|\bsides?\b/, 'plantain'],
  [/sauce/, 'sauce'],
  [/boissons? chaudes?|hot drinks?|\bcafe|coffee/, 'coffee'],
  [/\bthes\b|^\s*the\s*$|\bthe (vert|noir|a la|chaud|froid|menthe)|infusions?|\btea\b/, 'tea'],
  [/\bvins?\b|champagne|\bwine\b/, 'wine'],
  [/biere|beer/, 'beer'],
  [/cocktail/, 'cocktail'],
  [/chicha|shisha|narguile|hookah/, 'chicha'],
  [/smoothie|milk.?shake/, 'smoothie'],
  [/\bjus\b|juice|boissons? fraiches?|fresh drinks?/, 'juice'],
  [/\beaux?\b(?!-de-vie)|\bwater\b|minerale/, 'eau'],
  [/\bsodas?\b|(?<!noix de )\bcola\b|limonade|gazeuses?|soft drinks?|\bsofts?\b/, 'soda'],
  [/boissons?|drinks?|beverages?/, 'boissons'],
  [/\bplats?\b|\briz\b|thieb|africain|\bmains?\b/, 'rice'],
] as const;

export type IllustrationKey = (typeof RULES)[number][1];

/** Ordre de la galerie: plats, cuisine du monde et restauration rapide, douceurs, boissons. */
export const ILLUSTRATION_KEYS: readonly IllustrationKey[] = [
  'rice',
  'rizgras',
  'attieke',
  'yassa',
  'mafe',
  'ndole',
  'kedjenou',
  'foutou',
  'fish',
  'seafood',
  'skewers',
  'chicken',
  'steak',
  'plantain',
  'sauce',
  'soup',
  'pasta',
  'pizza',
  'burger',
  'hotdog',
  'tacos',
  'chawarma',
  'sandwich',
  'frites',
  'sushi',
  'wok',
  'salad',
  'starter',
  'vegetarien',
  'enfant',
  'formule',
  'breakfast',
  'viennoiserie',
  'crepes',
  'cake',
  'icecream',
  'degue',
  'fromage',
  'charcuterie',
  'juice',
  'gingembre',
  'soda',
  'eau',
  'boissons',
  'smoothie',
  'coffee',
  'tea',
  'wine',
  'beer',
  'cocktail',
  'chicha',
];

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

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function matchIllustration(name: string): IllustrationKey | null {
  const normalized = normalizeName(name);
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

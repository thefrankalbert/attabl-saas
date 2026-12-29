import { hasOwnIcon } from './CategoryIcon';

/**
 * Bibliotheque d'illustrations isometriques d'ATTABL pour les categories
 * (public/category-icons/attabl). Le restaurant en choisit une (`icon` vaut
 * alors "art:<cle>"), ou envoie sa photo; sans choix ni photo, le nom decide.
 * L'ordre compte: le plus precis d'abord ("Attieke poisson" avant "poisson").
 * Sur une meme rangee, il decide aussi qui est servi en premier.
 */
const ENTREE = /entree|starter|pour commencer/;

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
  [/formules?|menu du jour|plat du jour|combos?|set menus?|menu express|lunch/, 'formule'],
  [/bissap|bouye|tamarin|mocktails?|nectars?/, 'juice'],
  [/gingembre|gnamakoudji|ginger/, 'gingembre'],
  [/\bthes?\s+glace|iced tea|ice tea/, 'tea'],
  [/\bcafes?\s+glace|iced coffee/, 'coffee'],
  [/boissons?\s+glace|iced drinks?/, 'boissons'],
  [/glace|sorbet|ice.?cream/, 'icecream'],
  [/crepes?|gaufres?|waffles?|pancakes?/, 'crepes'],
  [/viennoiseries?|croissant|boulangerie|pain au chocolat|bakery/, 'viennoiserie'],
  [/dessert|douceurs?|^\s*(le |les |du )?sucre(e|es|s)?\s*$|patisserie|gateau|cake/, 'cake'],
  [/petit.?dej|breakfast|brunch/, 'breakfast'],
  [/samoussa|\bnems?\b/, 'starter'],
  [/salade|salad/, 'salad'],
  [ENTREE, 'salad'],
  [/soupe|soup|potage/, 'soup'],
  [/\bpates\b|pasta|spaghetti/, 'pasta'],
  [/pizza/, 'pizza'],
  [/burger/, 'burger'],
  [/hot.?dogs?/, 'hotdog'],
  [/tacos?|burrito|fajita|mexicain|mexican/, 'tacos'],
  [/chawarma|shawarma|kebab|doner|durum|\bwraps?\b/, 'chawarma'],
  [/sandwich|panini|casse.?croute|street.?food|entre deux doigts/, 'sandwich'],
  [/charcuterie|jambon|saucisson|cold cuts/, 'charcuterie'],
  [/fromages?|cheese/, 'fromage'],
  [/steak|entrecote|boeuf|\bbeef\b/, 'steak'],
  [/brochettes?|skewers?/, 'skewers'],
  [/poulet|volaille|chicken/, 'chicken'],
  [/grillades?|\bgrill\b|barbecue|\bbbq\b|viande|meat/, 'skewers'],
  [/frites?|\bfries\b/, 'frites'],
  [/alloco|aloko|plantain|accompagnement|garnitures?|\bsides?\b/, 'plantain'],
  [/sauce/, 'sauce'],
  [/boissons? chaudes?|hot drinks?|\bcafe|coffee/, 'coffee'],
  [/\bthes\b|^\s*the\s*$|\bthe (vert|noir|a la|chaud|froid|menthe)|infusions?|\btea\b/, 'tea'],
  [/\bvins?\b|champagne|\bwines?\b/, 'wine'],
  [/biere|beer/, 'beer'],
  [/cocktail|aperitifs?/, 'cocktail'],
  // Aucune image de spiritueux: la bouteille et son verre en tiennent lieu.
  [
    /spiritueux|\bspirits?\b|whisk(y|ey|ies)|vodka|\bgins?\b|cognacs?|\brhums?\b|\brums?\b|(a la|service) bouteille|bottle service|tequila|digestifs?|liqueurs?|(?<!sans )\balcools?\b(?![- ]free)|eaux?-de-vie/,
    'wine',
  ],
  [/chicha|shisha|narguile|hookah/, 'chicha'],
  [/smoothie|milk.?shake/, 'smoothie'],
  [/\bjus\b|juice|boissons? fraiches?|fresh drinks?/, 'juice'],
  [/\beaux?\b(?!-de-vie)|\bwater\b|minerale/, 'eau'],
  [/\bsodas?\b|(?<!noix de )\bcola\b|limonade|gazeuses?|soft drinks?|\bsofts?\b/, 'soda'],
  [/boissons?|drinks?|beverages?/, 'boissons'],
  [/tapas|a partager/, 'starter'],
  [/afrique|african|africain/, 'mafe'],
  // Mots de contexte, apres tous les produits: "Vins italiens" reste du vin.
  [/snacks?/, 'sandwich'],
  [/boucher\b/, 'steak'],
  [/pirogue|pecheurs?\b/, 'fish'],
  [/dolce vita|italien|italian/, 'pasta'],
  [/\bplats?\b|\briz\b|thieb|\bmains?\b/, 'rice'],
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

function matchRule(name: string): number {
  const normalized = normalizeName(name);
  return RULES.findIndex(([pattern]) => pattern.test(normalized));
}

export function matchIllustration(name: string): IllustrationKey | null {
  return RULES[matchRule(name)]?.[1] ?? null;
}

/** Images qui conviennent aussi, quand la premiere est deja sur la rangee. */
const ALTERNATES: Partial<Record<IllustrationKey, readonly IllustrationKey[]>> = {
  rice: ['yassa', 'rizgras', 'chicken'],
  mafe: ['yassa', 'rizgras', 'foutou'],
  fish: ['seafood'],
  steak: ['skewers'],
  pasta: ['pizza'],
  salad: ['starter'],
  starter: ['skewers'],
  sandwich: ['burger', 'chawarma', 'hotdog'],
  plantain: ['frites', 'sauce'],
  cake: ['crepes', 'icecream'],
  juice: ['smoothie', 'gingembre'],
  cocktail: ['smoothie'],
};

/** Nom indevinable: le plateau (entree, plat, dessert) est l'image la plus neutre. */
const FALLBACK: IllustrationKey = 'formule';

/**
 * Une image par carte de la rangee, dans le meme ordre (null: photo ou icone). Choix du restaurant,
 * sinon sa photo (null ici), sinon d'apres le nom: jamais deux fois la meme
 * tant qu'une autre convient.
 */
export function getRailIllustrations(
  categories: readonly { icon?: string | null; section: string; coverUrl?: string | null }[],
): (string | null)[] {
  const keys = categories.map((category) => pickedIllustration(category.icon));
  const used = new Set(keys);
  // A cote de "Salades", les entrees prennent les samoussas.
  const hasSalads = categories.some(
    (category) =>
      matchIllustration(category.section) === 'salad' &&
      !ENTREE.test(normalizeName(category.section)),
  );
  categories
    .map((category, index) => ({ category, index, rule: matchRule(category.section) }))
    .filter(
      ({ category, index, rule }) =>
        !keys[index] && !category.coverUrl && (rule >= 0 || !hasOwnIcon(category.icon)),
    )
    // Le nom le plus precis d'abord; les noms inconnus (-1) en dernier.
    .sort((a, b) => (a.rule < 0 ? RULES.length : a.rule) - (b.rule < 0 ? RULES.length : b.rule))
    .forEach(({ index, rule }) => {
      const entree = hasSalads && ENTREE.test(normalizeName(categories[index]?.section ?? ''));
      const primary = entree ? 'starter' : (RULES[rule]?.[1] ?? FALLBACK);
      const key =
        [primary, ...(ALTERNATES[primary] ?? [])].find((candidate) => !used.has(candidate)) ??
        primary;
      keys[index] = key;
      used.add(key);
    });
  return keys.map((key) => (key ? illustrationSrc(key) : null));
}

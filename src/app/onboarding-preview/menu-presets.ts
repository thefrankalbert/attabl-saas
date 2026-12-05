import type { CategorySuggestionKey } from '@/components/onboarding/menu/category-suggestions';
import { deriveCategoryIconKey } from '@/components/tenant/client/CategoryIcon';

/**
 * What a category holds, how to name one of its items in French, and quick-add examples
 * (FCFA, upscale restaurant prices in Abidjan). Keys follow the onboarding's own category
 * suggestions so a suggested category is always recognised.
 */
export interface CategoryKind {
  /** "une boisson", "un dessert"... used as "Ajouter une boisson". */
  item: string;
  examples: { name: string; price: number }[];
}

export const KINDS: Record<CategorySuggestionKey | 'generic', CategoryKind> = {
  starters: {
    item: 'une entrée',
    examples: [
      { name: 'Salade César', price: 7500 },
      { name: 'Carpaccio de bœuf', price: 9500 },
      { name: 'Velouté de saison', price: 6000 },
      { name: 'Accras de morue', price: 6500 },
    ],
  },
  mains: {
    item: 'un plat',
    examples: [
      { name: 'Filet de capitaine, beurre blanc', price: 14500 },
      { name: 'Côte de bœuf maturée', price: 38000 },
      { name: 'Risotto aux cèpes', price: 13000 },
      { name: 'Poulet rôti aux herbes', price: 11000 },
    ],
  },
  sides: {
    item: 'un accompagnement',
    examples: [
      { name: 'Frites maison', price: 3000 },
      { name: 'Alloco', price: 2500 },
      { name: 'Légumes sautés', price: 3000 },
      { name: 'Riz parfumé', price: 2000 },
    ],
  },
  desserts: {
    item: 'un dessert',
    examples: [
      { name: 'Fondant au chocolat', price: 6000 },
      { name: 'Crème brûlée', price: 5500 },
      { name: 'Salade de fruits frais', price: 4500 },
      { name: 'Tarte au citron meringuée', price: 5500 },
    ],
  },
  drinks: {
    item: 'une boisson',
    examples: [
      { name: 'Eau minérale 50 cl', price: 1500 },
      { name: 'Bissap maison', price: 3000 },
      { name: 'Jus de gingembre', price: 3000 },
      { name: 'Coca-Cola 33 cl', price: 2000 },
    ],
  },
  combos: {
    item: 'une formule',
    examples: [
      { name: 'Formule midi, entrée et plat', price: 15000 },
      { name: 'Formule affaires, trois plats', price: 22000 },
    ],
  },
  hotDrinks: {
    item: 'une boisson chaude',
    examples: [
      { name: 'Expresso', price: 2500 },
      { name: 'Cappuccino', price: 3500 },
      { name: 'Thé à la menthe', price: 2500 },
      { name: 'Chocolat chaud', price: 3500 },
    ],
  },
  breakfast: {
    item: 'un petit-déjeuner',
    examples: [
      { name: 'Petit-déjeuner continental', price: 9000 },
      { name: 'Omelette au choix', price: 5000 },
      { name: 'Corbeille de viennoiseries', price: 4500 },
    ],
  },
  pastries: {
    item: 'une pâtisserie',
    examples: [
      { name: 'Croissant', price: 1500 },
      { name: 'Pain au chocolat', price: 1800 },
      { name: 'Éclair au café', price: 3000 },
    ],
  },
  snacks: {
    item: 'un snack',
    examples: [
      { name: 'Club sandwich', price: 7500 },
      { name: 'Planche apéritive', price: 12000 },
      { name: 'Croque-monsieur', price: 6000 },
    ],
  },
  lightMeals: {
    item: 'un plat léger',
    examples: [
      { name: 'Salade niçoise', price: 8500 },
      { name: 'Wrap au poulet', price: 7000 },
      { name: 'Quiche du jour', price: 6500 },
    ],
  },
  cocktails: {
    item: 'un cocktail',
    examples: [
      { name: 'Mojito', price: 7000 },
      { name: 'Spritz', price: 7500 },
      { name: 'Piña colada', price: 7500 },
      { name: 'Cocktail maison sans alcool', price: 5000 },
    ],
  },
  beers: {
    item: 'une bière',
    examples: [
      { name: 'Flag 33 cl', price: 2000 },
      { name: 'Heineken 33 cl', price: 2500 },
      { name: 'Bière pression 50 cl', price: 3000 },
    ],
  },
  wines: {
    item: 'un vin',
    examples: [
      { name: 'Verre de vin rouge', price: 5000 },
      { name: 'Bouteille de Bordeaux', price: 35000 },
      { name: 'Coupe de champagne', price: 12000 },
    ],
  },
  burgers: {
    item: 'un burger',
    examples: [
      { name: 'Burger classique', price: 8000 },
      { name: 'Cheeseburger', price: 8500 },
      { name: 'Burger au poulet croustillant', price: 8000 },
    ],
  },
  roomService: {
    item: 'un article',
    examples: [
      { name: 'Club sandwich', price: 9000 },
      { name: 'Plateau petit-déjeuner', price: 12000 },
      { name: 'Burger room service', price: 10000 },
    ],
  },
  generic: { item: 'un article', examples: [] },
};

const ICON_TO_KIND: Partial<Record<ReturnType<typeof deriveCategoryIconKey>, keyof typeof KINDS>> =
  {
    starter: 'starters',
    dessert: 'desserts',
    drink: 'drinks',
    side: 'sides',
    burger: 'burgers',
    bakery: 'pastries',
  };

const strip = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Kind of a category: first an exact match on the onboarding's suggested labels, then the
 * storefront's keyword rules (accents removed so "Bières" reads as a drink), else generic.
 */
export function kindOf(
  name: string,
  labels: { key: CategorySuggestionKey; name: string }[],
): CategoryKind {
  const n = strip(name);
  const exact = labels.find((l) => strip(l.name) === n);
  if (exact) return KINDS[exact.key];
  const fromIcon = ICON_TO_KIND[deriveCategoryIconKey(n)];
  if (fromIcon) return KINDS[fromIcon];
  if (/plat|principal|grill|viande|poisson/.test(n)) return KINDS.mains;
  return KINDS.generic;
}

import type { CategorySuggestionKey } from '@/components/onboarding/menu/category-suggestions';
import { deriveCategoryIconKey } from '@/components/tenant/client/CategoryIcon';

/**
 * Quick-add examples per kind of category (FCFA prices, upscale restaurant in Abidjan).
 * Keys follow the onboarding's own category suggestions so a suggested category is
 * always recognised. Display text lives in i18n: onboarding.menuKinds.<key> for the
 * "Add a ..." label and onboarding.menuExamples.<example key> for each example name.
 */
export interface CategoryKind {
  examples: { key: string; price: number }[];
}

export type KindKey = CategorySuggestionKey | 'generic';

export const KINDS: Record<KindKey, CategoryKind> = {
  starters: {
    examples: [
      { key: 'caesarSalad', price: 7500 },
      { key: 'beefCarpaccio', price: 9500 },
      { key: 'seasonalSoup', price: 6000 },
      { key: 'codFritters', price: 6500 },
    ],
  },
  mains: {
    examples: [
      { key: 'captainFillet', price: 14500 },
      { key: 'agedRibeye', price: 38000 },
      { key: 'porciniRisotto', price: 13000 },
      { key: 'roastChicken', price: 11000 },
    ],
  },
  sides: {
    examples: [
      { key: 'houseFries', price: 3000 },
      { key: 'alloco', price: 2500 },
      { key: 'sauteedVegetables', price: 3000 },
      { key: 'fragrantRice', price: 2000 },
    ],
  },
  desserts: {
    examples: [
      { key: 'chocolateFondant', price: 6000 },
      { key: 'cremeBrulee', price: 5500 },
      { key: 'freshFruitSalad', price: 4500 },
      { key: 'lemonMeringuePie', price: 5500 },
    ],
  },
  drinks: {
    examples: [
      { key: 'mineralWater', price: 1500 },
      { key: 'houseBissap', price: 3000 },
      { key: 'gingerJuice', price: 3000 },
      { key: 'cola', price: 2000 },
    ],
  },
  combos: {
    examples: [
      { key: 'lunchSet', price: 15000 },
      { key: 'businessSet', price: 22000 },
    ],
  },
  hotDrinks: {
    examples: [
      { key: 'espresso', price: 2500 },
      { key: 'cappuccino', price: 3500 },
      { key: 'mintTea', price: 2500 },
      { key: 'hotChocolate', price: 3500 },
    ],
  },
  breakfast: {
    examples: [
      { key: 'continentalBreakfast', price: 9000 },
      { key: 'omelette', price: 5000 },
      { key: 'pastryBasket', price: 4500 },
    ],
  },
  pastries: {
    examples: [
      { key: 'croissant', price: 1500 },
      { key: 'painAuChocolat', price: 1800 },
      { key: 'coffeeEclair', price: 3000 },
    ],
  },
  snacks: {
    examples: [
      { key: 'clubSandwich', price: 7500 },
      { key: 'aperitifBoard', price: 12000 },
      { key: 'croqueMonsieur', price: 6000 },
    ],
  },
  lightMeals: {
    examples: [
      { key: 'nicoiseSalad', price: 8500 },
      { key: 'chickenWrap', price: 7000 },
      { key: 'quicheOfTheDay', price: 6500 },
    ],
  },
  cocktails: {
    examples: [
      { key: 'mojito', price: 7000 },
      { key: 'spritz', price: 7500 },
      { key: 'pinaColada', price: 7500 },
      { key: 'mocktail', price: 5000 },
    ],
  },
  beers: {
    examples: [
      { key: 'flag', price: 2000 },
      { key: 'heineken', price: 2500 },
      { key: 'draftBeer', price: 3000 },
    ],
  },
  wines: {
    examples: [
      { key: 'redWineGlass', price: 5000 },
      { key: 'bordeauxBottle', price: 35000 },
      { key: 'champagneGlass', price: 12000 },
    ],
  },
  burgers: {
    examples: [
      { key: 'classicBurger', price: 8000 },
      { key: 'cheeseburger', price: 8500 },
      { key: 'crispyChickenBurger', price: 8000 },
    ],
  },
  roomService: {
    examples: [
      { key: 'roomClub', price: 9000 },
      { key: 'breakfastTray', price: 12000 },
      { key: 'roomBurger', price: 10000 },
    ],
  },
  generic: {
    examples: [],
  },
};

const ICON_TO_KIND: Partial<Record<ReturnType<typeof deriveCategoryIconKey>, KindKey>> = {
  starter: 'starters',
  dessert: 'desserts',
  drink: 'drinks',
  side: 'sides',
  burger: 'burgers',
  bakery: 'pastries',
};

// Combining diacritical marks range, written as escapes to keep this file ASCII.
const strip = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * Kind of a category: first an exact match on the onboarding's suggested labels, then the
 * storefront's keyword rules (accents removed so "Bieres" reads as a drink), else generic.
 */
export function kindOf(
  name: string,
  labels: { key: CategorySuggestionKey; name: string }[],
): CategoryKind & { key: KindKey } {
  const n = strip(name);
  const exact = labels.find((l) => strip(l.name) === n);
  if (exact) return { key: exact.key, ...KINDS[exact.key] };
  const fromIcon = ICON_TO_KIND[deriveCategoryIconKey(n)];
  if (fromIcon) return { key: fromIcon, ...KINDS[fromIcon] };
  if (/plat|principal|grill|viande|poisson/.test(n)) return { key: 'mains', ...KINDS.mains };
  return { key: 'generic', ...KINDS.generic };
}

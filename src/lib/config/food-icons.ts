import {
  Apple01Icon,
  BeerIcon,
  CakeSliceIcon,
  CandyIcon,
  CarrotIcon,
  ChefHatIcon,
  CherryIcon,
  ChickenThighsIcon,
  Coffee01Icon,
  CookieIcon,
  CroissantIcon,
  DrinkIcon,
  EggIcon,
  FireIcon,
  FishFoodIcon,
  GlassWaterIcon,
  Globe02Icon,
  GrapesIcon,
  HamIcon,
  Hamburger01Icon,
  IceCream01Icon,
  Leaf01Icon,
  MilkBottleIcon,
  Moon02Icon,
  NutIcon,
  OrangeIcon,
  Pizza01Icon,
  PopcornIcon,
  Restaurant01Icon,
  SaladIcon,
  ShoppingBag01Icon,
  SoftDrink01Icon,
  SoftDrink02Icon,
  SoupIcon,
  SpoonAndForkIcon,
  StarIcon,
  SteakIcon,
  SunriseIcon,
  WheatIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';

export interface FoodIcon {
  name: string;
  component: IconSvgElement;
  keywords: string[];
}

export const FOOD_ICONS: FoodIcon[] = [
  {
    name: 'Salad',
    component: SaladIcon,
    keywords: ['salade', 'salad', 'entree', 'starter', 'crudites'],
  },
  {
    name: 'UtensilsCrossed',
    component: SpoonAndForkIcon,
    keywords: ['plat', 'main', 'principal', 'course', 'repas'],
  },
  {
    name: 'Beef',
    component: SteakIcon,
    keywords: ['viande', 'boeuf', 'beef', 'steak', 'grillade', 'grill', 'bbq', 'brochette'],
  },
  {
    name: 'Fish',
    component: FishFoodIcon,
    keywords: ['poisson', 'fish', 'seafood', 'fruits de mer', 'crevette', 'saumon'],
  },
  {
    name: 'Drumstick',
    component: ChickenThighsIcon,
    keywords: ['poulet', 'chicken', 'volaille', 'dinde', 'turkey', 'halal'],
  },
  {
    name: 'Ham',
    component: HamIcon,
    keywords: ['porc', 'pork', 'jambon', 'charcuterie', 'kebab'],
  },
  {
    name: 'Pizza',
    component: Pizza01Icon,
    keywords: ['pizza', 'italienne', 'italian'],
  },
  {
    name: 'Sandwich',
    component: Hamburger01Icon,
    keywords: ['sandwich', 'burger', 'panini', 'wrap', 'snack', 'rapide', 'fast'],
  },
  {
    name: 'Soup',
    component: SoupIcon,
    keywords: ['soupe', 'soup', 'bouillon', 'potage', 'consomme'],
  },
  {
    name: 'Egg',
    component: EggIcon,
    keywords: ['oeuf', 'egg', 'brunch', 'omelette'],
  },
  {
    name: 'Croissant',
    component: CroissantIcon,
    keywords: ['viennoiserie', 'boulangerie', 'bakery', 'pain', 'pastry'],
  },
  {
    name: 'CakeSlice',
    component: CakeSliceIcon,
    keywords: ['gateau', 'cake', 'patisserie', 'sucre', 'tarte', 'dessert'],
  },
  {
    name: 'Cookie',
    component: CookieIcon,
    keywords: ['biscuit', 'cookie', 'confiserie', 'gourmandise', 'petit four'],
  },
  {
    name: 'IceCream2',
    component: IceCream01Icon,
    keywords: ['glace', 'ice cream', 'sorbet', 'frozen'],
  },
  {
    name: 'Candy',
    component: CandyIcon,
    keywords: ['bonbon', 'candy', 'sucrerie', 'chocolat'],
  },
  {
    name: 'Coffee',
    component: Coffee01Icon,
    keywords: ['cafe', 'coffee', 'espresso', 'cappuccino', 'the', 'tea', 'chaud', 'hot'],
  },
  {
    name: 'CupSoda',
    component: SoftDrink01Icon,
    keywords: ['soda', 'jus', 'juice', 'boisson', 'drink', 'soft', 'froid', 'cola'],
  },
  {
    name: 'GlassWater',
    component: GlassWaterIcon,
    keywords: ['eau', 'water', 'mineral', 'boissons', 'beverages', 'drinks'],
  },
  {
    name: 'Wine',
    component: DrinkIcon,
    keywords: ['vin', 'wine', 'rouge', 'blanc', 'rose', 'alcool', 'bouteille'],
  },
  {
    name: 'Beer',
    component: BeerIcon,
    keywords: ['biere', 'beer', 'pression', 'blonde', 'brune'],
  },
  {
    name: 'Martini',
    component: SoftDrink02Icon,
    keywords: ['cocktail', 'mocktail', 'aperitif', 'alcoolise', 'sans alcool', 'mixologie', 'bar'],
  },
  {
    name: 'Grape',
    component: GrapesIcon,
    keywords: ['raisin', 'grape', 'vigne'],
  },
  {
    name: 'Citrus',
    component: OrangeIcon,
    keywords: ['citron', 'orange', 'citrus', 'agrume', 'limonade'],
  },
  {
    name: 'Cherry',
    component: CherryIcon,
    keywords: ['cerise', 'cherry', 'baies', 'fruits rouges'],
  },
  {
    name: 'Apple',
    component: Apple01Icon,
    keywords: ['pomme', 'apple', 'fruit', 'frais'],
  },
  {
    name: 'Carrot',
    component: CarrotIcon,
    keywords: ['carotte', 'carrot', 'legume', 'vegetable'],
  },
  {
    name: 'Leaf',
    component: Leaf01Icon,
    keywords: ['vegan', 'vegetarien', 'bio', 'nature', 'vert', 'ecolo', 'veggie'],
  },
  {
    name: 'Wheat',
    component: WheatIcon,
    keywords: ['ble', 'wheat', 'cereale', 'pates', 'pasta', 'farine'],
  },
  {
    name: 'Milk',
    component: MilkBottleIcon,
    keywords: ['lait', 'milk', 'dairy', 'fromage', 'cheese'],
  },
  {
    name: 'Nut',
    component: NutIcon,
    keywords: ['noix', 'nut', 'amande', 'cacahuete', 'apero', 'grignotage'],
  },
  {
    name: 'Popcorn',
    component: PopcornIcon,
    keywords: ['popcorn', 'mais', 'snacks', 'cinema'],
  },
  {
    name: 'Flame',
    component: FireIcon,
    keywords: ['feu', 'flame', 'grille', 'piment', 'epice'],
  },
  {
    name: 'ChefHat',
    component: ChefHatIcon,
    keywords: ['chef', 'specialite', 'signature', 'maison', 'gastronomie', 'recommande'],
  },
  {
    name: 'Utensils',
    component: Restaurant01Icon,
    keywords: ['general', 'divers', 'autre', 'formule', 'menu', 'plat du jour'],
  },
  {
    name: 'Star',
    component: StarIcon,
    keywords: ['star', 'populaire', 'bestseller', 'coup de coeur', 'incontournable', 'top'],
  },
  {
    name: 'Globe',
    component: Globe02Icon,
    keywords: ['international', 'mondial', 'world', 'asiatique', 'africain', 'indien', 'mexicain'],
  },
  {
    name: 'ShoppingBag',
    component: ShoppingBag01Icon,
    keywords: ['emporter', 'takeaway', 'takeout', 'livraison', 'delivery'],
  },
  {
    name: 'Sunrise',
    component: SunriseIcon,
    keywords: ['petit dejeuner', 'breakfast', 'matin', 'morning'],
  },
  {
    name: 'Moon',
    component: Moon02Icon,
    keywords: ['diner', 'dinner', 'soir', 'evening', 'nuit'],
  },
];

/**
 * Suggest the best matching icon for a category name.
 * Returns the icon name string or null if no match.
 */
export function suggestIconForName(name: string): string | null {
  if (!name.trim()) return null;
  const lower = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let best: string | null = null;
  let bestScore = 0;

  for (const icon of FOOD_ICONS) {
    for (const kw of icon.keywords) {
      const kwNorm = kw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (lower.includes(kwNorm) || kwNorm.includes(lower)) {
        const score = kwNorm.length;
        if (score > bestScore) {
          bestScore = score;
          best = icon.name;
        }
      }
    }
  }

  return best;
}

/**
 * Get the icon for a stored category icon name (names kept in the database).
 * Falls back to UtensilsCrossed for unknown names.
 */
export function getFoodIcon(name: string | null | undefined): IconSvgElement {
  return FOOD_ICONS.find((i) => i.name === name)?.component ?? SpoonAndForkIcon;
}

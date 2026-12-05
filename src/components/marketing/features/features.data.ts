import type { IconSvgElement } from '@hugeicons/react';
import {
  BedDoubleIcon,
  BookOpen01Icon,
  ChartIncreaseIcon,
  ChefHatIcon,
  Coins01Icon,
  CreditCardIcon,
  DashboardSquare01Icon,
  DeliveryTruck01Icon,
  File01Icon,
  Globe02Icon,
  HandCoinsIcon,
  Notification01Icon,
  Package01Icon,
  QrCodeIcon,
  RestaurantIcon,
  Shield01Icon,
  ShoppingBag01Icon,
  StarIcon,
  Table01Icon,
  Task01Icon,
  UserGroupIcon,
  WifiOff01Icon,
} from '@hugeicons/core-free-icons';

export type FeatureCategory = {
  id: string;
  media?: { src: string; w: number; h: number };
  items: { k: string; icon: IconSvgElement }[];
};

/** Structural definition (icons, media, item order); all text lives in marketing.features.categories.* */
export const FEATURE_CATEGORIES: FeatureCategory[] = [
  {
    id: 'menu',
    media: { src: '/marketing/sc-orders.png', w: 2403, h: 1617 },
    items: [
      { k: 'qr', icon: QrCodeIcon },
      { k: 'brand', icon: DashboardSquare01Icon },
      { k: 'dine', icon: RestaurantIcon },
      { k: 'bag', icon: ShoppingBag01Icon },
      { k: 'truck', icon: DeliveryTruck01Icon },
      { k: 'bed', icon: BedDoubleIcon },
    ],
  },
  {
    id: 'caisse',
    items: [
      { k: 'card', icon: CreditCardIcon },
      { k: 'coins', icon: Coins01Icon },
      { k: 'tip', icon: HandCoinsIcon },
      { k: 'offline', icon: WifiOff01Icon },
      { k: 'daily', icon: Shield01Icon },
    ],
  },
  {
    id: 'cuisine',
    media: { src: '/marketing/sc-kds.png', w: 2360, h: 1640 },
    items: [
      { k: 'kds', icon: ChefHatIcon },
      { k: 'tables', icon: Table01Icon },
      { k: 'staff', icon: UserGroupIcon },
      { k: 'recipes', icon: BookOpen01Icon },
    ],
  },
  {
    id: 'stock',
    media: { src: '/marketing/app-inventaire-full.png', w: 2344, h: 1348 },
    items: [
      { k: 'stock', icon: Package01Icon },
      { k: 'alerts', icon: Notification01Icon },
      { k: 'suppliers', icon: Task01Icon },
      { k: 'cost', icon: BookOpen01Icon },
    ],
  },
  {
    id: 'rapports',
    items: [
      { k: 'dashboard', icon: ChartIncreaseIcon },
      { k: 'reports', icon: File01Icon },
      { k: 'bestsellers', icon: StarIcon },
      { k: 'multivenue', icon: Globe02Icon },
    ],
  },
  {
    id: 'equipe',
    items: [
      { k: 'roles', icon: UserGroupIcon },
      { k: 'multivenue', icon: Globe02Icon },
      { k: 'unlimited', icon: DashboardSquare01Icon },
      { k: 'ownership', icon: Shield01Icon },
    ],
  },
];

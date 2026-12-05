import {
  Analytics01Icon,
  Book02Icon,
  CashierIcon,
  ChartDecreaseIcon,
  ChartLineData01Icon,
  CheckListIcon,
  ChefHatIcon,
  CookBookIcon,
  Coupon01Icon,
  DeliveryTruck01Icon,
  GridViewIcon,
  Home01Icon,
  Idea01Icon,
  Image01Icon,
  Invoice01Icon,
  InvoiceIcon,
  Location01Icon,
  Megaphone01Icon,
  MenuRestaurantIcon,
  MoneySafeIcon,
  PrinterIcon,
  Restaurant01Icon,
  ScrollTextIcon,
  ServingFoodIcon,
  TimelineListIcon,
  Wallet01Icon,
  WarehouseIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';

// --- Types ----------------------------------------------

type NavItemConfig = {
  /** Relative path appended to basePath (e.g. '/menus') */
  path: string;
  icon: IconSvgElement;
  /** i18n key in 'sidebar' namespace */
  labelKey: string;
  highlight?: boolean;
};

// Pas de permission ici: la permission d'un lien est celle de sa ROUTE
// (`permissionForAdminSubPath`), lue par la barre laterale, la barre du bas et
// la palette de commandes. Une seconde table ici divergeait de la route.

export type NavGroupConfig = {
  id: string;
  /** i18n key in 'sidebar' namespace */
  titleKey: string;
  icon: IconSvgElement;
  items: NavItemConfig[];
  /** If set, group is a direct link (no sub-items) */
  directPath?: string;
  highlight?: boolean;
  /** Section bucket used by the redesigned sidebar (mono uppercase header).
   * Groups with the same section label are grouped under that heading.
   * If omitted the group is rendered alone above the sections. */
  sectionKey?: 'operations' | 'catalog' | 'marketing';
};

// --- Navigation Configuration ---------------------------

export const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'dashboard',
    titleKey: 'navDashboard',
    icon: Home01Icon,
    directPath: '',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'orders',
    titleKey: 'navOrders',
    icon: Invoice01Icon,
    directPath: '/orders',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'organization',
    titleKey: 'groupOrganization',
    icon: MenuRestaurantIcon,
    sectionKey: 'catalog',
    items: [
      {
        path: '/menus',
        icon: Book02Icon,
        labelKey: 'navMenus',
      },
      {
        path: '/categories',
        icon: GridViewIcon,
        labelKey: 'navCategories',
      },
      {
        path: '/items',
        icon: Restaurant01Icon,
        labelKey: 'navDishes',
      },
      {
        path: '/inventory',
        icon: WarehouseIcon,
        labelKey: 'navInventory',
      },
      {
        path: '/inventory/counts',
        icon: CheckListIcon,
        labelKey: 'navInventoryCounts',
      },
      {
        path: '/recipes',
        icon: CookBookIcon,
        labelKey: 'navRecipes',
      },
      {
        path: '/suppliers',
        icon: DeliveryTruck01Icon,
        labelKey: 'navSuppliers',
      },
    ],
  },
  {
    id: 'marketing',
    titleKey: 'groupMarketing',
    icon: Megaphone01Icon,
    sectionKey: 'marketing',
    items: [
      {
        path: '/announcements',
        icon: Megaphone01Icon,
        labelKey: 'navAnnouncements',
      },
      {
        path: '/coupons',
        icon: Coupon01Icon,
        labelKey: 'navCoupons',
      },
      {
        path: '/suggestions',
        icon: Idea01Icon,
        labelKey: 'navSuggestions',
      },
      {
        path: '/ads',
        icon: Image01Icon,
        labelKey: 'navAds',
      },
      {
        path: '/supports',
        icon: PrinterIcon,
        labelKey: 'navSupports',
      },
    ],
  },
  {
    id: 'pos',
    titleKey: 'navPos',
    icon: CashierIcon,
    directPath: '/pos',
    highlight: true,
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'kitchen',
    titleKey: 'navKitchen',
    icon: ChefHatIcon,
    directPath: '/kitchen',
    highlight: true,
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'service',
    titleKey: 'navService',
    icon: ServingFoodIcon,
    directPath: '/service',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'analyse',
    titleKey: 'groupAnalyse',
    icon: Analytics01Icon,
    items: [
      {
        path: '/reports',
        icon: Analytics01Icon,
        labelKey: 'navReports',
      },
      {
        path: '/reports/venues',
        icon: Location01Icon,
        labelKey: 'navVenueReports',
      },
      {
        path: '/reports/advanced',
        icon: ChartLineData01Icon,
        labelKey: 'navAdvancedReports',
      },
      {
        path: '/stock-history',
        icon: TimelineListIcon,
        labelKey: 'navStockHistory',
      },
      {
        path: '/stock-losses',
        icon: ChartDecreaseIcon,
        labelKey: 'navStockLosses',
      },
      {
        path: '/invoices',
        icon: InvoiceIcon,
        labelKey: 'navInvoices',
      },
      {
        path: '/audit-logs',
        icon: ScrollTextIcon,
        labelKey: 'navAuditLogs',
      },
      {
        path: '/my-sales',
        icon: Wallet01Icon,
        labelKey: 'navMySales',
      },
      {
        path: '/cash-register',
        icon: MoneySafeIcon,
        labelKey: 'navCashRegister',
      },
    ],
  },
];

/**
 * Bottom nav items for mobile admin (5 items max), par poste. Ce ne sont que
 * des CANDIDATS: AdminBottomNav retire ensuite chaque entree dont la route est
 * refusee au membre (permissions effectives). Chaque liste suit
 * `BOTTOM_NAV_ORDER`.
 */
const BOTTOM_NAV_ITEMS: Record<string, string[]> = {
  owner: ['dashboard', 'orders', 'pos', 'kitchen', 'analyse'],
  manager: ['dashboard', 'orders', 'pos', 'kitchen', 'analyse'],
  chef: ['dashboard', 'orders', 'kitchen', 'organization', 'analyse'],
  cashier: ['dashboard', 'orders', 'pos', 'organization', 'analyse'],
  bartender: ['dashboard', 'orders', 'pos', 'kitchen', 'organization'],
  reception: ['dashboard', 'orders', 'pos', 'organization', 'analyse'],
  waiter: ['dashboard', 'orders', 'pos', 'service', 'organization'],
  cook: ['dashboard', 'orders', 'kitchen', 'organization', 'analyse'],
  crew: ['dashboard', 'orders', 'pos', 'kitchen', 'service'],
  sales: ['dashboard', 'orders', 'pos', 'organization', 'analyse'],
  production: ['dashboard', 'orders', 'kitchen', 'organization', 'analyse'],
};

/** Ordre des onglets du bas: le service d'abord, l'analyse en dernier. */
const BOTTOM_NAV_ORDER = [
  'dashboard',
  'orders',
  'pos',
  'kitchen',
  'service',
  'organization',
  'analyse',
];

/**
 * Onglets du bas CANDIDATS d'un membre: l'union de ceux de tous ses postes
 * (chef + caissier garde la caisse, caissier + serveur garde le service), dans
 * l'ordre `BOTTOM_NAV_ORDER`. L'appelant retire ceux que ses droits n'ouvrent
 * pas, PUIS garde les 5 premiers. Sans poste, la liste la plus large: ses
 * droits (aucun) filtrent ensuite.
 */
export function bottomNavItemsFor(postes: readonly string[]): string[] {
  const wanted = new Set(postes.flatMap((poste) => BOTTOM_NAV_ITEMS[poste] ?? []));
  if (wanted.size === 0) return BOTTOM_NAV_ITEMS.owner;
  return BOTTOM_NAV_ORDER.filter((id) => wanted.has(id));
}

import {
  LayoutDashboard,
  ShoppingBag,
  ClipboardList,
  UtensilsCrossed,
  BookOpen,
  Package,
  BookOpenCheck,
  Truck,
  Megaphone,
  Tag,
  Lightbulb,
  Printer,
  Image as ImageIcon,
  Laptop,
  ChefHat,
  UserCheck,
  BarChart3,
  MapPin,
  ChartNoAxesCombined,
  History,
  TrendingDown,
  Receipt,
  ScrollText,
  Wallet,
  Landmark,
} from 'lucide-react';

// --- Types ----------------------------------------------

type NavItemConfig = {
  /** Relative path appended to basePath (e.g. '/menus') */
  path: string;
  icon: typeof LayoutDashboard;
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
  icon: typeof LayoutDashboard;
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
    icon: LayoutDashboard,
    directPath: '',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'orders',
    titleKey: 'navOrders',
    icon: ShoppingBag,
    directPath: '/orders',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'organization',
    titleKey: 'groupOrganization',
    icon: ClipboardList,
    sectionKey: 'catalog',
    items: [
      {
        path: '/menus',
        icon: ClipboardList,
        labelKey: 'navMenus',
      },
      {
        path: '/categories',
        icon: UtensilsCrossed,
        labelKey: 'navCategories',
      },
      {
        path: '/items',
        icon: BookOpen,
        labelKey: 'navDishes',
      },
      {
        path: '/inventory',
        icon: Package,
        labelKey: 'navInventory',
      },
      {
        path: '/inventory/counts',
        icon: ClipboardList,
        labelKey: 'navInventoryCounts',
      },
      {
        path: '/recipes',
        icon: BookOpenCheck,
        labelKey: 'navRecipes',
      },
      {
        path: '/suppliers',
        icon: Truck,
        labelKey: 'navSuppliers',
      },
    ],
  },
  {
    id: 'marketing',
    titleKey: 'groupMarketing',
    icon: Megaphone,
    sectionKey: 'marketing',
    items: [
      {
        path: '/announcements',
        icon: Megaphone,
        labelKey: 'navAnnouncements',
      },
      {
        path: '/coupons',
        icon: Tag,
        labelKey: 'navCoupons',
      },
      {
        path: '/suggestions',
        icon: Lightbulb,
        labelKey: 'navSuggestions',
      },
      {
        path: '/ads',
        icon: ImageIcon,
        labelKey: 'navAds',
      },
      {
        path: '/supports',
        icon: Printer,
        labelKey: 'navSupports',
      },
    ],
  },
  {
    id: 'pos',
    titleKey: 'navPos',
    icon: Laptop,
    directPath: '/pos',
    highlight: true,
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'kitchen',
    titleKey: 'navKitchen',
    icon: ChefHat,
    directPath: '/kitchen',
    highlight: true,
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'service',
    titleKey: 'navService',
    icon: UserCheck,
    directPath: '/service',
    items: [],
    sectionKey: 'operations',
  },
  {
    id: 'analyse',
    titleKey: 'groupAnalyse',
    icon: BarChart3,
    items: [
      {
        path: '/reports',
        icon: BarChart3,
        labelKey: 'navReports',
      },
      {
        path: '/reports/venues',
        icon: MapPin,
        labelKey: 'navVenueReports',
      },
      {
        path: '/reports/advanced',
        icon: ChartNoAxesCombined,
        labelKey: 'navAdvancedReports',
      },
      {
        path: '/stock-history',
        icon: History,
        labelKey: 'navStockHistory',
      },
      {
        path: '/stock-losses',
        icon: TrendingDown,
        labelKey: 'navStockLosses',
      },
      {
        path: '/invoices',
        icon: Receipt,
        labelKey: 'navInvoices',
      },
      {
        path: '/audit-logs',
        icon: ScrollText,
        labelKey: 'navAuditLogs',
      },
      {
        path: '/my-sales',
        icon: Wallet,
        labelKey: 'navMySales',
      },
      {
        path: '/cash-register',
        icon: Landmark,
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

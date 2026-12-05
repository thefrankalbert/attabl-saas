import {
  Analytics01Icon,
  Book02Icon,
  CashierIcon,
  ChartDecreaseIcon,
  CheckListIcon,
  ChefHatIcon,
  CookBookIcon,
  Coupon01Icon,
  DeliveryTruck01Icon,
  GridViewIcon,
  HelpCircleIcon,
  Home01Icon,
  Idea01Icon,
  Image01Icon,
  Invoice01Icon,
  MenuRestaurantIcon,
  Megaphone01Icon,
  MoneySafeIcon,
  Package01Icon,
  PrinterIcon,
  QrCode01Icon,
  ReceiptTextIcon,
  Restaurant01Icon,
  ServingFoodIcon,
  SlidersHorizontalIcon,
  TimelineListIcon,
  Wallet01Icon,
  WarehouseIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import type { PermissionLevels } from '@/lib/permissions';

// --- Types ----------------------------------------------

export type ShellNavItem = {
  /** Relative path appended to basePath ('' = dashboard home) */
  path: string;
  /** NAV_GROUPS id used for segment group-level hiding */
  groupId: string;
  icon: IconSvgElement;
  labelKey: string;
  /**
   * Pages rattachees: le lien reste actif sur elles. Les pages d'analyse ont
   * leurs onglets sous "Rapports" (AnalyseTabs): un lien chacune dans la barre
   * ferait doublon, mais "Rapports" doit rester allume dessus.
   */
  alsoActiveOn?: readonly string[];
};

// --- Nav structure (mirrors the maquette sections) ------

export const MAIN: ShellNavItem[] = [
  { path: '', groupId: 'dashboard', icon: Home01Icon, labelKey: 'navDashboard' },
  { path: '/orders', groupId: 'orders', icon: Invoice01Icon, labelKey: 'navOrders' },
  // Ardoises (comptes clients): meme permission que sa route (`orders.pay`).
  {
    path: '/orders/house-accounts',
    groupId: 'orders',
    icon: ReceiptTextIcon,
    labelKey: 'navHouseAccounts',
  },
  { path: '/pos', groupId: 'pos', icon: CashierIcon, labelKey: 'navPos' },
  { path: '/kitchen', groupId: 'kitchen', icon: ChefHatIcon, labelKey: 'navKitchen' },
  { path: '/service', groupId: 'service', icon: ServingFoodIcon, labelKey: 'navService' },
];

export const CATALOGUE: ShellNavItem[] = [
  { path: '/menus', groupId: 'organization', icon: Book02Icon, labelKey: 'navMenus' },
  { path: '/categories', groupId: 'organization', icon: GridViewIcon, labelKey: 'navCategories' },
  { path: '/items', groupId: 'organization', icon: Restaurant01Icon, labelKey: 'navDishes' },
  { path: '/qr-codes', groupId: 'organization', icon: QrCode01Icon, labelKey: 'navQrCodes' },
];

// Toutes les pages du restaurant ont leur lien: 11 n'etaient joignables que par
// une URL tapee a la main (audit d'equipe du 2026-11-27, DASH-16, DASH-18). La
// permission de chaque lien reste celle de sa route (permissionForAdminSubPath).
export const MARKETING: ShellNavItem[] = [
  {
    path: '/announcements',
    groupId: 'marketing',
    icon: Megaphone01Icon,
    labelKey: 'navAnnouncements',
  },
  { path: '/coupons', groupId: 'marketing', icon: Coupon01Icon, labelKey: 'navCoupons' },
  { path: '/suggestions', groupId: 'marketing', icon: Idea01Icon, labelKey: 'navSuggestions' },
  { path: '/ads', groupId: 'marketing', icon: Image01Icon, labelKey: 'navAds' },
  { path: '/supports', groupId: 'marketing', icon: PrinterIcon, labelKey: 'navSupports' },
];

export const GESTION: ShellNavItem[] = [
  { path: '/inventory', groupId: 'organization', icon: WarehouseIcon, labelKey: 'navInventory' },
  {
    path: '/inventory/counts',
    groupId: 'organization',
    icon: CheckListIcon,
    labelKey: 'navInventoryCounts',
  },
  // Lien propre: le chef (inventory.view sans reports.view) n'a pas "Rapports"
  // et n'atteignait les pertes qu'en tapant l'URL.
  {
    path: '/stock-losses',
    groupId: 'analyse',
    icon: ChartDecreaseIcon,
    labelKey: 'navStockLosses',
  },
  {
    path: '/stock-history',
    groupId: 'analyse',
    icon: TimelineListIcon,
    labelKey: 'navStockHistory',
  },
  {
    path: '/suppliers',
    groupId: 'organization',
    icon: DeliveryTruck01Icon,
    labelKey: 'navSuppliers',
  },
  { path: '/recipes', groupId: 'organization', icon: CookBookIcon, labelKey: 'navRecipes' },
];

export const ANALYSE: ShellNavItem[] = [
  {
    path: '/reports',
    groupId: 'analyse',
    icon: Analytics01Icon,
    labelKey: 'navReports',
    alsoActiveOn: ['/invoices', '/audit-logs'],
  },
  // Lot 2 : "Mes ventes" (`reports.own`), toutes les formules.
  { path: '/my-sales', groupId: 'analyse', icon: Wallet01Icon, labelKey: 'navMySales' },
  // Lot 3 : la caisse (ouverture, comptage a l'aveugle, cloture) et le code de
  // validation des responsables.
  { path: '/cash-register', groupId: 'analyse', icon: MoneySafeIcon, labelKey: 'navCashRegister' },
];

/**
 * Lien actif = le plus PRECIS qui correspond, alias `alsoActiveOn` compris: sur
 * /inventory/counts, "Inventaires physiques" et non "Inventaire"; sur
 * /reports/venues (onglet de Rapports), "Rapports".
 */
export function activeNavPath(
  pathname: string,
  basePath: string,
  items: readonly Pick<ShellNavItem, 'path' | 'alsoActiveOn'>[],
): string | null {
  let best: { path: string; length: number } | null = null;
  for (const item of items) {
    for (const candidate of [item.path, ...(item.alsoActiveOn ?? [])]) {
      if (!isPathActive(pathname, basePath, candidate)) continue;
      if (!best || candidate.length > best.length)
        best = { path: item.path, length: candidate.length };
    }
  }
  return best?.path ?? null;
}

export function isPathActive(pathname: string, basePath: string, itemPath: string): boolean {
  const fullPath = `${basePath}${itemPath}`;
  if (itemPath === '') {
    return pathname === basePath || pathname === `${basePath}/`;
  }
  return pathname === fullPath || pathname.startsWith(`${fullPath}/`);
}

// --- Regroupement en 3 sections (Service, Carte, Gestion) -------------------
//
// Les sections ne CONTIENNENT que des references aux listes ci-dessus: aucune
// page n'est ajoutee ni retiree, chaque lien garde la permission de sa route et
// le masquage par type d'etablissement (groupId / chemin).

type ShellNavLink = { kind: 'link'; item: ShellNavItem };

export type ShellNavFolder = {
  kind: 'folder';
  id: string;
  labelKey: string;
  /** Cle du namespace `segment.<famille>` qui remplace `labelKey` (vocabulaire du metier). */
  segmentLabelKey?: 'catalogFolder';
  icon: IconSvgElement;
  children: ShellNavItem[];
};

/**
 * Entrees hors du jeu de pages: "Reglages" ouvre la fenetre des reglages (meme
 * onglet que le menu du compte), "Aide" mene a /support (deja lie depuis le menu
 * du compte, sans permission). Le test de couverture compare les feuilles
 * `link` et `folder` seulement.
 */
type ShellNavExtra =
  | { kind: 'settings'; labelKey: string; icon: IconSvgElement }
  | { kind: 'help'; labelKey: string; icon: IconSvgElement; path: string };

type ShellNavEntry = ShellNavLink | ShellNavFolder | ShellNavExtra;

/** Le titre de chaque section vient de useNavLabels (celui de "Carte" suit le metier). */
export type ShellNavSectionId = 'service' | 'carte' | 'gestion';

export type ShellNavSection = {
  id: ShellNavSectionId;
  entries: ShellNavEntry[];
};

const byPath = (list: ShellNavItem[], path: string): ShellNavItem => {
  const found = list.find((i) => i.path === path);
  if (!found) throw new Error(`shell-nav: page inconnue ${path}`);
  return found;
};

const link = (list: ShellNavItem[], path: string): ShellNavLink => ({
  kind: 'link',
  item: byPath(list, path),
});

export const SHELL_NAV_SECTIONS: ShellNavSection[] = [
  {
    id: 'service',
    entries: [
      link(MAIN, ''),
      {
        kind: 'folder',
        id: 'orders',
        labelKey: 'navOrders',
        icon: Invoice01Icon,
        children: [byPath(MAIN, '/orders'), byPath(MAIN, '/orders/house-accounts')],
      },
      link(MAIN, '/pos'),
      link(MAIN, '/kitchen'),
      link(MAIN, '/service'),
    ],
  },
  {
    id: 'carte',
    entries: [
      {
        kind: 'folder',
        id: 'catalog',
        labelKey: 'navMenus',
        segmentLabelKey: 'catalogFolder',
        icon: MenuRestaurantIcon,
        children: [
          byPath(CATALOGUE, '/menus'),
          byPath(CATALOGUE, '/categories'),
          byPath(CATALOGUE, '/items'),
        ],
      },
      link(CATALOGUE, '/qr-codes'),
      {
        kind: 'folder',
        id: 'marketing',
        labelKey: 'groupMarketing',
        icon: Megaphone01Icon,
        children: [...MARKETING],
      },
    ],
  },
  {
    id: 'gestion',
    entries: [
      {
        kind: 'folder',
        id: 'stock',
        labelKey: 'navStockFolderNoRecipes',
        icon: Package01Icon,
        children: [...GESTION],
      },
      {
        kind: 'folder',
        id: 'reports',
        labelKey: 'navReports',
        icon: Analytics01Icon,
        children: [...ANALYSE],
      },
      { kind: 'settings', labelKey: 'navSettingsShort', icon: SlidersHorizontalIcon },
      { kind: 'help', labelKey: 'navSupport', icon: HelpCircleIcon, path: '/support' },
    ],
  },
];

/**
 * Section d'une page. Les pages hors de la barre (rapports par espace, factures,
 * journal d'audit...) sont des pages de gestion: la palette de commandes les
 * range sous "Gestion".
 */
export function shellSectionOfPath(path: string): ShellNavSectionId {
  for (const section of SHELL_NAV_SECTIONS) {
    if (sectionLeaves([section]).some((leaf) => leaf.path === path)) return section.id;
  }
  return 'gestion';
}

/** Toutes les pages (feuilles) des sections, dans l'ordre d'affichage. */
export function sectionLeaves(sections: readonly ShellNavSection[]): ShellNavItem[] {
  return sections.flatMap((section) =>
    section.entries.flatMap((entry): ShellNavItem[] => {
      if (entry.kind === 'link') return [entry.item];
      if (entry.kind === 'folder') return entry.children;
      return [];
    }),
  );
}

export type VisibleNavOptions = {
  hiddenGroupIds: ReadonlySet<string>;
  hiddenItemPaths: ReadonlySet<string>;
  /** Permissions effectives. Absentes = tout montrer (la route et l'action protegent). */
  levels?: PermissionLevels;
};

/**
 * Filtre les sections: masquage par type d'etablissement puis par permission
 * (memes regles que l'ancienne liste plate). Un dossier sans enfant visible
 * disparait; un dossier avec un seul enfant visible devient un lien simple
 * (par exemple "Mes ventes" seul chez un serveur).
 */
export function buildVisibleNav(
  sections: readonly ShellNavSection[],
  { hiddenGroupIds, hiddenItemPaths, levels }: VisibleNavOptions,
): ShellNavSection[] {
  const isVisible = (item: ShellNavItem) =>
    !hiddenGroupIds.has(item.groupId) &&
    !hiddenItemPaths.has(item.path) &&
    (!levels || canOpenAdminSubPath(item.path, levels));

  return sections
    .map((section) => ({
      ...section,
      entries: section.entries.flatMap((entry): ShellNavEntry[] => {
        if (entry.kind === 'link') return isVisible(entry.item) ? [entry] : [];
        if (entry.kind === 'folder') {
          const children = entry.children.filter(isVisible);
          if (children.length === 0) return [];
          if (children.length === 1) return [{ kind: 'link', item: children[0] }];
          return [{ ...entry, children }];
        }
        return [entry];
      }),
    }))
    .filter((section) => section.entries.length > 0);
}

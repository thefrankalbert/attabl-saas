'use client';

import { usePathname, useParams } from 'next/navigation';
import Link from 'next/link';
import { Fragment } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { useNavLabels } from '@/hooks/useNavLabels';
import { useBreadcrumbLabels } from '@/hooks/useBreadcrumbLabel';
import { ArrowLeft01Icon, Home01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

/**
 * Map of URL segments to sidebar i18n keys.
 * Uses the same keys as navigation-config.ts labelKey values.
 */
export const SEGMENT_LABEL_MAP: Record<string, string> = {
  orders: 'navOrders',
  menus: 'navMenus',
  categories: 'navCategories',
  items: 'navDishes',
  inventory: 'navInventory',
  recipes: 'navRecipes',
  suppliers: 'navSuppliers',
  announcements: 'navAnnouncements',
  coupons: 'navCoupons',
  suggestions: 'navSuggestions',
  pos: 'navPos',
  kitchen: 'navKitchen',
  service: 'navService',
  reports: 'navReports',
  venues: 'navVenueReports',
  advanced: 'navAdvancedReports',
  'stock-history': 'navStockHistory',
  'stock-losses': 'navStockLosses',
  'my-sales': 'navMySales',
  'cash-register': 'navCashRegister',
  counts: 'navStockCounts',
  'qr-codes': 'navQrCodes',
  ads: 'navAds',
  settings: 'navSettings',
  users: 'navUsers',
  subscription: 'navSubscription',
  permissions: 'navPermissions',
  tables: 'navTables',
  invoices: 'navInvoices',
  'audit-logs': 'navAuditLogs',
  support: 'navSupport',
  supports: 'navSupports',
  'house-accounts': 'navHouseAccounts',
  espaces: 'navSpaces',
};

/** decodeURIComponent throws URIError on malformed input (e.g. "%E0"); fall back to the raw segment. */
function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function AdminBreadcrumbs({ establishmentType }: { establishmentType?: string }) {
  const pathname = usePathname();
  const params = useParams();
  const t = useTranslations('sidebar');
  const { itemLabel } = useNavLabels(establishmentType);
  const site = params?.site as string | undefined;
  const nameOf = useBreadcrumbLabels();

  if (!site) return null;

  // Sur le sous-domaine (slug.attabl.com) l'URL visible est `/admin/...`: la
  // reecriture vers `/sites/<slug>/...` ne se voit pas dans usePathname.
  const basePath = pathname.startsWith(`/sites/${site}/admin`) ? `/sites/${site}/admin` : '/admin';

  // Strip the base path to get relative segments. Anchored guard: if the
  // pathname does not start with the rewritten base (e.g. middleware behavior
  // change), render nothing rather than bogus crumbs from a no-op replace.
  if (!pathname.startsWith(basePath)) return null;
  const relativePath = pathname.slice(basePath.length);
  const segments = relativePath.split('/').filter(Boolean);

  // Dashboard: le titre est celui du h1 du tableau de bord, pas de fil d'Ariane.
  if (segments.length < 1) return null;

  // Modele shadcn dashboard-01: la page courante est toujours la derniere miette
  // (BreadcrumbPage, aria-current). Le h1 sr-only de la page reste l'unique h1.
  const crumbs = segments.map((segment, index) => {
    const href = `${basePath}/${segments.slice(0, index + 1).join('/')}`;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment);
    const labelKey = SEGMENT_LABEL_MAP[segment];
    const label = labelKey
      ? itemLabel(labelKey)
      : isUuid
        ? (nameOf(segment) ?? `#${segment.slice(0, 8).toUpperCase()}`)
        : safeDecodeSegment(segment);

    return { href, label, current: index === segments.length - 1 };
  });
  // Sous lg, seule la page courante tient dans l'en-tete (a 768 px barre
  // laterale depliee, la zone utile fait ~500 px).
  const ancestorOnly = 'hidden lg:inline-flex';
  // Sans les parents, un seul lien retour (certaines pages n'ont ni menu ni bouton).
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;

  return (
    <Breadcrumb className="min-w-0 overflow-hidden">
      {/* Gris du theme admin (clair et sombre): text-neutral-500 du composant
          restait a 4.2:1 sur le fond sombre. */}
      <BreadcrumbList className="flex-nowrap overflow-hidden text-xs text-[var(--muted-foreground)] md:text-sm">
        {parent && (
          <BreadcrumbItem className="shrink-0 lg:hidden">
            <BreadcrumbLink asChild className="hover:text-[var(--foreground)]">
              <Link href={parent.href} aria-label={parent.label}>
                <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.5} aria-hidden />
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
        )}
        {/* Accueil seulement a partir de la profondeur 2: seul, il ne porte aucune navigation. */}
        {segments.length >= 2 && (
          <BreadcrumbItem className={ancestorOnly}>
            <BreadcrumbLink asChild className="hover:text-[var(--foreground)]">
              <Link href={basePath} aria-label={t('navDashboard')}>
                <HugeiconsIcon icon={Home01Icon} size={16} strokeWidth={1.5} aria-hidden />
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
        )}
        {/* Fragment, pas <span>: un <ol> ne doit contenir que des <li> (axe: list). */}
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.href}>
            {(index > 0 || segments.length >= 2) && (
              <BreadcrumbSeparator className={ancestorOnly} />
            )}
            {/* min-w-0 + truncate: a 320 px le libelle etait coupe net par la liste. */}
            <BreadcrumbItem className={crumb.current ? 'min-w-0' : cn('min-w-0', ancestorOnly)}>
              {crumb.current ? (
                <BreadcrumbPage className="truncate text-[var(--foreground)]">
                  {crumb.label}
                </BreadcrumbPage>
              ) : (
                <BreadcrumbLink asChild className="truncate hover:text-[var(--foreground)]">
                  <Link href={crumb.href}>{crumb.label}</Link>
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

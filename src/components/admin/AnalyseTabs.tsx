'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Chart03Icon,
  ChartBarLineIcon,
  ArrowDown01Icon,
  HistoryIcon,
  Location01Icon,
  ReceiptTextIcon,
  ScrollTextIcon,
  TradeDownIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { permissionForAdminSubPath } from '@/lib/auth/admin-route-permissions';

export const ANALYSE_TABS = [
  { path: '/reports', labelKey: 'tabReports', icon: Chart03Icon },
  { path: '/reports/venues', labelKey: 'tabVenueReports', icon: Location01Icon },
  { path: '/reports/advanced', labelKey: 'tabAdvancedReports', icon: ChartBarLineIcon },
  { path: '/stock-history', labelKey: 'tabStockHistory', icon: HistoryIcon },
  { path: '/stock-losses', labelKey: 'tabStockLosses', icon: TradeDownIcon },
  { path: '/invoices', labelKey: 'tabInvoices', icon: ReceiptTextIcon },
  { path: '/audit-logs', labelKey: 'tabAuditLogs', icon: ScrollTextIcon },
] as const;

export default function AnalyseTabs() {
  const pathname = usePathname();
  const t = useTranslations('reports');
  const { can } = usePermissions();
  // Un onglet dont la route est refusee au membre n'est pas propose: il menait a
  // un refus (manager sur Factures, Journal d'audit). Audit d'equipe du
  // 2026-11-27, contre-audit du lot 4.
  const tabs = ANALYSE_TABS.filter(({ path }) => {
    const required = permissionForAdminSubPath(path);
    return required == null || can(required);
  });
  const basePath = pathname.replace(
    /\/(reports|stock-history|stock-losses|invoices|audit-logs).*$/,
    '',
  );

  // L'onglet actif est celui dont le chemin est le plus long a correspondre:
  // /reports/venues ne doit pas allumer aussi l'onglet /reports.
  const matches = (p: string) => {
    const h = `${basePath}${p}`;
    return pathname === h || pathname.startsWith(`${h}/`);
  };
  const isActive = (path: string) =>
    matches(path) && !tabs.some((o) => o.path.length > path.length && matches(o.path));
  const current = tabs.find(({ path }) => isActive(path)) ?? tabs[0];

  return (
    <div className="border-b border-app-border pb-2 mb-1">
      {/* Sous xl les sept onglets ne tiennent pas sur une ligne: menu deroulant. */}
      {current && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1.5 xl:hidden">
              <HugeiconsIcon icon={current.icon} size={14} strokeWidth={1.5} />
              {t(current.labelKey)}
              <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {tabs.map(({ path, labelKey, icon }) => (
              <DropdownMenuItem key={path} asChild>
                <Link
                  href={`${basePath}${path}`}
                  aria-current={isActive(path) ? 'page' : undefined}
                >
                  <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
                  {t(labelKey)}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <div className="hidden flex-wrap items-center gap-1 xl:flex">
        {tabs.map(({ path, labelKey, icon }) => (
          <Link
            key={path}
            href={`${basePath}${path}`}
            aria-current={isActive(path) ? 'page' : undefined}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors',
              isActive(path)
                ? 'bg-accent/10 text-accent'
                : 'text-app-text-muted hover:text-app-text hover:bg-app-hover',
            )}
          >
            <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
            {t(labelKey)}
          </Link>
        ))}
      </div>
    </div>
  );
}

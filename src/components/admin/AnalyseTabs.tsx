'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Chart03Icon,
  ChartBarLineIcon,
  HistoryIcon,
  Location01Icon,
  ReceiptTextIcon,
  ScrollTextIcon,
  TradeDownIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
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

  // La rangee defile: l'onglet de la page ouverte doit etre visible a l'arrivee.
  // tabs.length: les droits arrivent apres le premier rendu.
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname, tabs.length]);

  return (
    // ScrollArea shadcn (barre visible): a 1024 px barre depliee, le dernier onglet
    // etait coupe net sans indice de defilement.
    <ScrollArea type="auto" className="border-b border-app-border pb-3 mb-1">
      <div className="flex w-max items-center gap-1">
        {tabs.map(({ path, labelKey, icon }) => {
          const href = `${basePath}${path}`;
          // L'onglet actif est celui dont le chemin est le plus long a correspondre:
          // /reports/venues ne doit pas allumer aussi l'onglet /reports.
          const matches = (p: string) => {
            const h = `${basePath}${p}`;
            return pathname === h || pathname.startsWith(`${h}/`);
          };
          const active =
            matches(path) && !tabs.some((o) => o.path.length > path.length && matches(o.path));
          return (
            <Link
              key={path}
              href={href}
              ref={active ? activeRef : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors',
                active
                  ? 'bg-accent/10 text-accent'
                  : 'text-app-text-muted hover:text-app-text hover:bg-app-hover',
              )}
            >
              <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
              {t(labelKey)}
            </Link>
          );
        })}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );
}

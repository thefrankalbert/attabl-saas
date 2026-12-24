'use client';

import { useMemo, useState } from 'react';
import { useTimeZone, useTranslations } from 'next-intl';
import { ArrowDown01Icon, ArrowUp01Icon, ReceiptTextIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { csvCell } from '@/lib/utils/csv';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import { buildTablePdf } from '@/lib/pdf/table-pdf';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Order } from '@/types/admin.types';
import { orderStatusRequirement } from '@/lib/admin-roles';
import { usePermissions } from '@/hooks/usePermissions';
import {
  HEAD_CLS,
  NEXT_STATUS,
  PAGE_SIZE,
  ORDER_COL_CLS,
  OPTIONAL_COL_CLS,
  TYPE_COL_CLS,
  PAYMENT_META,
  STATUS_META,
  TAB_FILTER,
  type ColKey,
  type TabKey,
} from './orders-table.constants';
import { OrdersTableToolbar } from './OrdersTableToolbar';
import { OrdersTableSelectionBar } from './OrdersTableSelectionBar';
import { OrdersTableRow } from './OrdersTableRow';
import { OrdersTableCard } from './OrdersTableCard';
import { OrdersTableFooter } from './OrdersTableFooter';
import Link from 'next/link';

interface OrdersTableProps {
  orders: Order[];
  /** Commandes de la periode en base (la liste peut en montrer moins). */
  totalCount?: number;
  formatValue: (n: number) => string;
  /** Nom du restaurant, en-tete du PDF. */
  restaurantName: string;
  locale: string;
  adminBase: string;
  /**
   * Current time in ms - used for the urgency indicator on pending orders.
   * null until hydrated (useMinuteClock): no date scoping and no relative
   * time on the server render, so server and client HTML match.
   */
  nowMs: number | null;
  /** Advance/cancel order status (bulk actions + row menu) */
  onStatusChange?: (orderId: string, newStatus: string) => Promise<void> | void;
}

export function OrdersTable({
  orders,
  totalCount,
  formatValue,
  restaurantName,
  locale,
  adminBase,
  nowMs,
  onStatusChange,
}: OrdersTableProps) {
  const t = useTranslations('admin');
  const { can } = usePermissions();
  const to = useTranslations('orders');
  const tPdf = useTranslations('pdfExport');
  const tc = useTranslations('common');
  const timeZone = useTimeZone();

  const [tab, setTab] = useState<TabKey>('all');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<'id' | 'time' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [cols, setCols] = useState<Record<ColKey, boolean>>({
    type: false,
    payment: true,
    items: true,
  });

  // La periode (?range=) est appliquee EN BASE par useDashboardStats, dans le
  // fuseau du restaurant: la liste recue est deja celle de la periode.
  const dateScoped = orders;

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { all: 0, pending: 0, kitchen: 0, served: 0, cancelled: 0 };
    for (const o of dateScoped) {
      c.all += 1;
      (Object.keys(TAB_FILTER) as TabKey[]).forEach((k) => {
        if (k !== 'all' && TAB_FILTER[k](o.status)) c[k] += 1;
      });
    }
    return c;
  }, [dateScoped]);

  const filtered = useMemo(() => {
    const list = dateScoped.filter((o) => TAB_FILTER[tab](o.status));
    if (!sortKey) return list;
    const dir = sortDir === 'asc' ? 1 : -1;
    return list.toSorted((a, b) => {
      if (sortKey === 'id') {
        return (a.order_number || a.id).localeCompare(b.order_number || b.id) * dir;
      }
      return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
    });
  }, [dateScoped, tab, sortKey, sortDir]);

  const toggleSort = (key: 'id' | 'time') => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Sortable header label, shared by the desktop table head and the phone list head.
  const sortButton = (key: 'id' | 'time', label: string) => (
    <Button
      type="button"
      variant="ghost"
      onClick={() => toggleSort(key)}
      className="h-auto gap-1 p-0 text-[13px] font-medium text-[var(--muted-foreground)] hover:bg-transparent hover:text-[var(--foreground)]"
    >
      {label}
      {sortKey === key &&
        (sortDir === 'asc' ? (
          <HugeiconsIcon icon={ArrowUp01Icon} size={14} strokeWidth={1.5} className="opacity-70" />
        ) : (
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={14}
            strokeWidth={1.5}
            className="opacity-70"
          />
        ))}
    </Button>
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const rows = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleRow = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allPageSelected = rows.length > 0 && rows.every((o) => selected.has(o.id));
  const togglePage = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) rows.forEach((o) => next.delete(o.id));
      else rows.forEach((o) => next.add(o.id));
      return next;
    });

  const changeTab = (key: TabKey) => {
    setTab(key);
    setPage(0);
  };

  // Export the current view (selected rows, else the active tab) as PDF or CSV.
  const exportTable = (pdf = false) => {
    const source = selected.size > 0 ? filtered.filter((o) => selected.has(o.id)) : filtered;
    const header = [
      t('colOrder'),
      t('colTime'),
      t('colStatus'),
      t('colPayment'),
      t('colAmount'),
      t('colItems'),
    ];
    const lines = source.map((o) => [
      o.order_number || o.id.slice(0, 8),
      new Date(o.created_at).toLocaleString(
        locale,
        pdf ? { dateStyle: 'short', timeStyle: 'short', timeZone } : { timeZone },
      ),
      to((STATUS_META[o.status] ?? STATUS_META.pending).labelKey),
      o.payment_status ? t(PAYMENT_META[o.payment_status].labelKey) : '-',
      // total_price is integer minor units - format via formatValue (minor-aware)
      // so the export matches the on-screen amount column.
      formatValue(o.total_price),
      String((o.items ?? []).reduce((s, it) => s + (it.quantity || 0), 0)),
    ]);
    return { header, lines, source };
  };

  const exportCsv = () => {
    const { header, lines } = exportTable();
    const csv = [header, ...lines]
      .map((r) => r.map((c) => csvCell(String(c))).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'commandes.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    try {
      const { header, lines, source } = exportTable(true);
      const doc = await buildTablePdf({
        footer: tPdf('footer'),
        totals: [
          tPdf('total'),
          '',
          '',
          '',
          formatValue(source.reduce((sum, o) => sum + (o.total_price || 0), 0)),
          String(lines.reduce((sum, l) => sum + Number(l[5]), 0)),
        ],
        title: t('ordersPdfTitle'),
        restaurantName,
        meta: [
          t('ordersPdfMeta', {
            count: lines.length,
            date: new Date().toLocaleString(locale, {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone,
            }),
          }),
        ],
        columns: header.map((label, i) => ({ label, align: i >= 4 ? 'right' : 'left' })),
        rows: lines,
      });
      doc.save(`commandes-${format(new Date(), 'yyyyMMdd')}.pdf`);
    } catch (err: unknown) {
      logger.error('Failed to export orders PDF', err);
      toast.error(t('ordersPdfError'));
    } finally {
      setExportingPdf(false);
    }
  };

  const selectedOrders = () => filtered.filter((o) => selected.has(o.id));
  // Statut suivant que CE membre a le droit de poser (meme regle que le
  // serveur): "en preparation" et "pret" sont des gestes de cuisine.
  const nextAllowed = (o: Order) => {
    // D5: une commande a valider se valide, elle n'avance pas.
    if (o.awaiting_validation) return undefined;
    const next = NEXT_STATUS[o.status];
    return next && can(orderStatusRequirement(next)) ? next : undefined;
  };
  const bulkAdvance = () => {
    if (!onStatusChange) return;
    for (const o of selectedOrders()) {
      const next = nextAllowed(o);
      if (next) onStatusChange(o.id, next);
    }
  };
  const bulkCancel = () => {
    if (!onStatusChange) return;
    for (const o of selectedOrders()) onStatusChange(o.id, 'cancelled');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      {/* Liste plafonnee: on le DIT, avec le lien vers toutes les commandes. */}
      {totalCount !== undefined && totalCount > orders.length && (
        <p className="border-b border-[var(--border)] px-3 py-2 text-xs text-[var(--muted-foreground)] sm:px-4">
          {t('ordersListCapped', { shown: orders.length, total: totalCount })}{' '}
          <Link
            href={`${adminBase}/orders`}
            className="font-medium text-[var(--foreground)] underline underline-offset-2"
          >
            {t('viewAll')}
          </Link>
        </p>
      )}
      {/* Controls header: tabs, column picker and pagination, pinned to the top */}
      <div className="flex flex-col gap-3 border-b border-[var(--border)] p-3 sm:p-4">
        <OrdersTableToolbar
          tab={tab}
          counts={counts}
          onChangeTab={changeTab}
          cols={cols}
          setCols={setCols}
          adminBase={adminBase}
        />

        {/* Selection bar (maquette .sel-bar) */}
        {selected.size > 0 && (
          <OrdersTableSelectionBar
            count={selected.size}
            canChangeStatus={!!onStatusChange}
            canAdvance={selectedOrders().some((o) => nextAllowed(o) !== undefined)}
            onBulkAdvance={bulkAdvance}
            onBulkCancel={bulkCancel}
            exportingPdf={exportingPdf}
            onExportPdf={() => void exportPdf()}
            onExportCsv={exportCsv}
          />
        )}

        <OrdersTableFooter
          selectedCount={selected.size}
          pageSize={pageSize}
          setPageSize={setPageSize}
          setPage={setPage}
          safePage={safePage}
          pageCount={pageCount}
        />
      </div>

      {/* Live orders or the empty state - fills the rest of the card */}
      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-[var(--muted)]">
              <HugeiconsIcon
                icon={ReceiptTextIcon}
                size={24}
                strokeWidth={1.5}
                className="text-[var(--muted-foreground)]"
              />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--foreground)]">
                {t('ordersTableEmpty')}
              </p>
              <p className="mx-auto max-w-xs text-[13px] text-[var(--muted-foreground)]">
                {t('ordersTableEmptyHint')}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Phone: stacked cards, nothing scrolls sideways */}
            <div className="md:hidden">
              <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--muted)] px-3 py-2">
                <Checkbox
                  checked={allPageSelected}
                  onCheckedChange={togglePage}
                  aria-label={tc('aria.selectPage')}
                />
                {sortButton('id', t('colOrder'))}
                {sortButton('time', t('colTime'))}
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {rows.map((o) => (
                  <OrdersTableCard
                    key={o.id}
                    order={o}
                    cols={cols}
                    selected={selected.has(o.id)}
                    onToggle={toggleRow}
                    adminBase={adminBase}
                    locale={locale}
                    nowMs={nowMs}
                    formatValue={formatValue}
                  />
                ))}
              </ul>
            </div>
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow className="bg-[var(--muted)] hover:bg-[var(--muted)]">
                  <TableHead className={cn(HEAD_CLS, 'w-10')}>
                    <Checkbox
                      checked={allPageSelected}
                      onCheckedChange={togglePage}
                      aria-label={tc('aria.selectPage')}
                    />
                  </TableHead>
                  <TableHead className={cn(HEAD_CLS, ORDER_COL_CLS)}>
                    {sortButton('id', t('colOrder'))}
                  </TableHead>
                  <TableHead className={HEAD_CLS}>{sortButton('time', t('colTime'))}</TableHead>
                  {cols.type && (
                    <TableHead className={cn(HEAD_CLS, TYPE_COL_CLS)}>{t('colType')}</TableHead>
                  )}
                  <TableHead className={HEAD_CLS}>{t('colStatus')}</TableHead>
                  {cols.payment && (
                    <TableHead className={cn(HEAD_CLS, OPTIONAL_COL_CLS)}>
                      {t('colPayment')}
                    </TableHead>
                  )}
                  <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('colAmount')}</TableHead>
                  <TableHead className={cn(HEAD_CLS, 'w-10')} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((o) => (
                  <OrdersTableRow
                    key={o.id}
                    order={o}
                    cols={cols}
                    selected={selected.has(o.id)}
                    onToggle={toggleRow}
                    adminBase={adminBase}
                    locale={locale}
                    nowMs={nowMs}
                    formatValue={formatValue}
                  />
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </div>
    </div>
  );
}

'use client';

import { useState, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Alert02Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import AdminModal from '@/components/admin/AdminModal';
import { Card } from '@/components/ui/card';
import { formatQuantity } from '@/lib/inventory/quantity-format';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import { useStaffStockReport } from '@/hooks/queries/useStaffStockReport';

type ReportPeriod = '7d' | '30d' | 'month';

interface StaffStockReportDialogProps {
  tenantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function StaffStockReportDialog({
  tenantId,
  open,
  onOpenChange,
}: StaffStockReportDialogProps) {
  const t = useTranslations('stockHistory');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [period, setPeriod] = useState<ReportPeriod>('7d');

  const { startISO, endISO } = useMemo(() => {
    const now = new Date();
    const end = now.toISOString();
    if (period === '7d') {
      const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      return { startISO: start, endISO: end };
    }
    if (period === '30d') {
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      return { startISO: start, endISO: end };
    }
    // 'month': start of current month
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    return { startISO: start, endISO: end };
  }, [period]);

  const {
    data = [],
    isLoading,
    error,
    refetch,
  } = useStaffStockReport(tenantId, startISO, endISO, open);

  const columns = [
    { key: 'out_qty', label: t('staffReportColOut'), cls: 'text-status-error font-semibold' },
    { key: 'in_qty', label: t('staffReportColIn'), cls: 'text-status-success font-semibold' },
    { key: 'movements_count', label: t('staffReportColCount'), cls: 'text-app-text-secondary' },
    {
      key: 'manual_remove_qty',
      label: t('staffReportColManualRemove'),
      cls: 'text-app-text-secondary',
    },
    {
      key: 'adjustment_out_qty',
      label: t('staffReportColAdjustment'),
      cls: 'text-app-text-secondary',
    },
    {
      key: 'order_destock_qty',
      label: t('staffReportColOrderDestock'),
      cls: 'text-app-text-muted',
    },
  ] as const;

  return (
    <AdminModal
      isOpen={open}
      onClose={() => onOpenChange(false)}
      title={t('staffReportTitle')}
      description={t('staffReportSubtitle')}
      size="lg"
    >
      {/* min-w-0: le tableau defile dans son cadre au lieu d'elargir la fenetre. */}
      <div className="min-w-0 space-y-4">
        {/* Period selector */}
        <Select value={period} onValueChange={(v) => setPeriod(v as ReportPeriod)}>
          <SelectTrigger aria-label={t('staffReportPeriodLabel')} className="w-full sm:w-56 h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">{t('staffReportPeriod7')}</SelectItem>
            <SelectItem value="30d">{t('staffReportPeriod30')}</SelectItem>
            <SelectItem value="month">{t('staffReportPeriodMonth')}</SelectItem>
          </SelectContent>
        </Select>

        {/* Content area */}
        {isLoading ? (
          <ListRowsSkeleton rows={4} />
        ) : error ? (
          <div role="alert">
            <AdminEmptyState
              icon={Alert02Icon}
              title={t('staffReportError')}
              action={
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                  {tc('retry')}
                </Button>
              }
            />
          </div>
        ) : data.length === 0 ? (
          <AdminEmptyState icon={UserGroupIcon} title={t('staffReportEmpty')} />
        ) : (
          <>
            {/* Sous lg, une carte par employe: sept colonnes ne tiennent pas. */}
            <div className="space-y-3 lg:hidden">
              {data.map((row, idx) => (
                <Card key={row.author_id ?? idx} className="p-4">
                  <p className="font-medium text-app-text break-words">
                    {row.author_name ?? t('unattributed')}
                  </p>
                  <dl className="mt-2 space-y-1 text-sm">
                    {columns.map((c) => (
                      <div key={c.key} className="flex justify-between gap-3">
                        <dt className="text-app-text-secondary">{c.label}</dt>
                        <dd className={cn('tabular-nums', c.cls)}>
                          {formatQuantity(row[c.key], locale)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ))}
            </div>
            <div className="hidden rounded-lg border border-app-border/60 lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={HEAD_CLS}>{t('staffReportColAuthor')}</TableHead>
                    {columns.map((c) => (
                      <TableHead key={c.key} className={cn(HEAD_CLS, 'text-right')}>
                        {c.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((row, idx) => (
                    <TableRow key={row.author_id ?? idx}>
                      <TableCell className={cn(CELL_CLS, 'font-medium')}>
                        {row.author_name ?? t('unattributed')}
                      </TableCell>
                      {columns.map((c) => (
                        <TableCell
                          key={c.key}
                          className={cn(CELL_CLS, 'text-right tabular-nums', c.cls)}
                        >
                          {formatQuantity(row[c.key], locale)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </AdminModal>
  );
}

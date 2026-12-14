'use client';

import { formatQuantity } from '@/lib/inventory/quantity-format';
import { useState, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Alert02Icon, TradeDownIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '@/components/ui/table';
import RoleGuard from '@/components/admin/RoleGuard';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import { StatusBadge } from '@/components/admin/shared/StatusBadge';
import { formatCurrency } from '@/lib/utils/currency';
import { dayRangeToIso } from '@/lib/utils/day-range';
import { actionGetLossesByReason } from '@/app/actions/inventory';
import type { LossByReason, LossReasonCode } from '@/types/inventory.types';
import type { CurrencyCode } from '@/types/admin.types';

interface LossesReportClientProps {
  tenantId: string;
  currency: string;
  initialRows: LossByReason[];
}

export default function LossesReportClient({
  tenantId,
  currency,
  initialRows,
}: LossesReportClientProps) {
  const t = useTranslations('losses');
  const tc = useTranslations('common');
  const locale = useLocale();

  const [rows, setRows] = useState<LossByReason[]>(initialRows);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const reasonLabel = useCallback((code: LossReasonCode) => t(`reason_${code}`), [t]);

  // Dates au format YYYY-MM-DD: la comparaison de chaines suit l'ordre chronologique.
  const invalidRange = startDate !== '' && endDate !== '' && startDate > endDate;

  const applyFilter = useCallback(async () => {
    if (invalidRange) return;
    setLoading(true);
    setError(false);
    // Journees entieres: le jour "Au" est inclus (voir day-range.ts).
    const { start, end } = dayRangeToIso(startDate, endDate);
    const r = await actionGetLossesByReason(tenantId, { startDate: start, endDate: end });
    if (r.success) {
      setRows(r.data ?? []);
    } else {
      setError(true);
    }
    setLoading(false);
  }, [tenantId, startDate, endDate, invalidRange]);

  return (
    <RoleGuard permission="inventory.view">
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
        <div className="shrink-0 space-y-4">
          <AdminPageHeader title={t('title')} />

          {/* Date-range filter */}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label
                htmlFor="losses-start-date"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('from')}
              </Label>
              <Input
                id="losses-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 w-40"
              />
            </div>
            <div>
              <Label
                htmlFor="losses-end-date"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('to')}
              </Label>
              <Input
                id="losses-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 w-40"
              />
            </div>
            <Button
              onClick={applyFilter}
              disabled={loading || invalidRange}
              variant="default"
              className="h-9"
            >
              {t('apply')}
            </Button>
          </div>
          {invalidRange && (
            <p role="alert" className="text-sm text-status-error">
              {t('invalidRange')}
            </p>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
          {loading ? (
            <ListRowsSkeleton />
          ) : error ? (
            <div role="alert">
              <AdminEmptyState
                icon={Alert02Icon}
                title={tc('loadingError')}
                action={
                  <Button variant="outline" size="sm" onClick={applyFilter}>
                    {tc('retry')}
                  </Button>
                }
              />
            </div>
          ) : rows.length === 0 ? (
            <AdminEmptyState icon={TradeDownIcon} title={t('empty')} />
          ) : (
            <SectionCard icon={TradeDownIcon} title={t('title')}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={HEAD_CLS}>{t('reason')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('nbMovements')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('totalQty')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('valuedCost')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.reason_code}>
                      <TableCell className={CELL_CLS}>
                        <StatusBadge tone="destructive" icon={TradeDownIcon}>
                          {reasonLabel(row.reason_code)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
                      >
                        {row.nb_movements}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums font-mono text-app-text')}
                      >
                        {formatQuantity(row.total_qty, locale)}
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-right tabular-nums text-app-text')}>
                        {formatCurrency(row.total_cost_value, currency as CurrencyCode)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </SectionCard>
          )}
        </div>
      </div>
    </RoleGuard>
  );
}

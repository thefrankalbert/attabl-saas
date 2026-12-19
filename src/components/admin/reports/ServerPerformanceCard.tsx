'use client';

import { useTranslations } from 'next-intl';
import { UserGroupIcon } from '@hugeicons/core-free-icons';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CHART_PALETTE } from '@/lib/design-tokens';
import type { CurrencyFormatter, ServerStats } from './reports.types';

interface ServerPerformanceCardProps {
  serverStats: ServerStats[];
  fmt: CurrencyFormatter;
}

export function ServerPerformanceCard({ serverStats, fmt }: ServerPerformanceCardProps) {
  const t = useTranslations('reports');
  const tc = useTranslations('common');
  const rows = serverStats.map((s) => ({ ...s, label: s.serverName || tc('teamMember') }));

  return (
    <SectionCard icon={UserGroupIcon} title={t('serverPerformance')}>
      {serverStats.length === 0 ? (
        <AdminEmptyState icon={UserGroupIcon} title={t('noServerData')} compact />
      ) : (
        <div className="space-y-4">
          <ResponsiveContainer width="100%" height={Math.max(serverStats.length * 40, 100)}>
            <BarChart
              data={rows}
              layout="vertical"
              margin={{ top: 0, right: 10, bottom: 0, left: 0 }}
            >
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: 'var(--app-text-muted)' }}
                axisLine={{ stroke: 'var(--app-border)' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--app-text-secondary)' }}
                axisLine={false}
                tickLine={false}
                width={100}
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--app-elevated)',
                  border: '1px solid var(--app-border)',
                  borderRadius: '8px',
                  color: 'var(--app-text)',
                  fontSize: 12,
                }}
                labelStyle={{ color: 'var(--app-text-muted)', fontSize: 11 }}
                formatter={(value) => {
                  const numericValue = typeof value === 'number' ? value : Number(value ?? 0);
                  return [`${Number.isFinite(numericValue) ? numericValue : 0}`, t('ordersCount')];
                }}
              />
              <Bar dataKey="orders" fill={CHART_PALETTE[3]} radius={[0, 4, 4, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>

          {/* Compact server table */}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('serverName')}</TableHead>
                <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('ordersCount')}</TableHead>
                <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('revenueLabel')}</TableHead>
                {/* Below sm, and between lg and xl (two cards side by side),
                    average and tips move under the server name: the 5 columns
                    overflowed the card (measured at 375 and 1024 px). */}
                <TableHead
                  className={cn(
                    HEAD_CLS,
                    'hidden sm:table-cell lg:hidden xl:table-cell text-right',
                  )}
                >
                  {t('avgOrderValue')}
                </TableHead>
                <TableHead
                  className={cn(
                    HEAD_CLS,
                    'hidden sm:table-cell lg:hidden xl:table-cell text-right',
                  )}
                >
                  {t('tipsLabel')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.serverId}>
                  <TableCell
                    className={cn(CELL_CLS, 'whitespace-normal font-medium text-app-text')}
                  >
                    {s.label}
                    <span className="block text-xs font-normal text-app-text-muted sm:hidden lg:block xl:hidden">
                      {t('avgOrderValue')} : {fmt(s.avgOrder)}
                    </span>
                    <span className="block text-xs font-normal text-app-text-muted sm:hidden lg:block xl:hidden">
                      {t('tipsLabel')} : {fmt(s.tips)}
                    </span>
                  </TableCell>
                  <TableCell
                    className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
                  >
                    {s.orders}
                  </TableCell>
                  <TableCell
                    className={cn(CELL_CLS, 'text-right tabular-nums font-semibold text-app-text')}
                  >
                    {fmt(s.revenue)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      CELL_CLS,
                      'hidden sm:table-cell lg:hidden xl:table-cell text-right tabular-nums text-app-text-secondary',
                    )}
                  >
                    {fmt(s.avgOrder)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      CELL_CLS,
                      'hidden sm:table-cell lg:hidden xl:table-cell text-right tabular-nums text-app-text-secondary',
                    )}
                  >
                    {fmt(s.tips)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}

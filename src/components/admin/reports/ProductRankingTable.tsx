'use client';

import { useTranslations } from 'next-intl';
import { ChartColumnIcon } from '@hugeicons/core-free-icons';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { CurrencyFormatter, TopItem } from './reports.types';

interface ProductRankingTableProps {
  topItems: TopItem[];
  fmt: CurrencyFormatter;
}

export function ProductRankingTable({ topItems, fmt }: ProductRankingTableProps) {
  const t = useTranslations('reports');
  // Rapports de la carte : aucune colonne de montant, jamais un "0 FCFA".
  const showRevenue = topItems.some((item) => item.revenue !== null);

  return (
    <SectionCard icon={ChartColumnIcon} title={t('productRanking')}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className={HEAD_CLS}>#</TableHead>
            <TableHead className={HEAD_CLS}>{t('productName')}</TableHead>
            <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('ordersCount')}</TableHead>
            {showRevenue && (
              <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('revenueLabel')}</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {topItems.map((item, index) => (
            <TableRow key={item.id}>
              <TableCell className={cn(CELL_CLS, 'tabular-nums text-app-text-muted')}>
                {index + 1}
              </TableCell>
              <TableCell
                className={cn(CELL_CLS, 'whitespace-normal break-words font-medium text-app-text')}
              >
                {item.name}
              </TableCell>
              <TableCell
                className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
              >
                {item.quantity}
              </TableCell>
              {showRevenue && (
                <TableCell
                  className={cn(CELL_CLS, 'text-right tabular-nums font-semibold text-app-text')}
                >
                  {item.revenue === null ? '-' : fmt(item.revenue)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  );
}

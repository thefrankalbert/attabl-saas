'use client';

import { useTranslations } from 'next-intl';
import { PieChartIcon } from '@hugeicons/core-free-icons';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { CHART_PALETTE } from '@/lib/design-tokens';
import type { CategoryBreakdown, CurrencyFormatter } from './reports.types';

interface CategoryBreakdownCardProps {
  categories: CategoryBreakdown[];
  fmt: CurrencyFormatter;
}

export function CategoryBreakdownCard({ categories, fmt }: CategoryBreakdownCardProps) {
  const t = useTranslations('reports');

  return (
    <SectionCard icon={PieChartIcon} title={t('categoryBreakdown')}>
      {/* Le chiffre d'affaires compte les paiements recus sur la periode, la
          repartition compte les commandes passees sur la periode: une commande
          passee un jour et payee le lendemain change de jour d'un bloc a
          l'autre. On le dit plutot que de laisser croire a une erreur. */}
      <p className="mb-4 text-xs text-app-text-secondary">{t('categoryBreakdownBasis')}</p>
      {categories.length === 0 ? (
        <AdminEmptyState icon={PieChartIcon} title={t('noCategories')} compact />
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie
              data={categories.map((cat) => ({
                name: cat.category,
                value: cat.revenue,
                percentage: cat.percentage,
              }))}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={80}
              paddingAngle={2}
              strokeWidth={0}
            >
              {categories.map((_cat, idx) => (
                <Cell key={`cell-${idx}`} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: 'var(--app-elevated)',
                border: '1px solid var(--app-border)',
                borderRadius: '8px',
                color: 'var(--app-text)',
                fontSize: 12,
              }}
              formatter={(value, name) => {
                const numericValue = typeof value === 'number' ? value : Number(value ?? 0);
                return [
                  fmt(Number.isFinite(numericValue) ? numericValue : 0),
                  typeof name === 'string' ? name : '',
                ];
              }}
            />
            <Legend
              verticalAlign="bottom"
              iconType="circle"
              iconSize={6}
              formatter={(value: string) => (
                <span className="text-[11px] text-app-text-secondary">{value}</span>
              )}
            />
          </PieChart>
        </ResponsiveContainer>
      )}
    </SectionCard>
  );
}

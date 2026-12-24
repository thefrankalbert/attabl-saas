'use client';

// Bloc officiel shadcn dashboard-01 (chart-area-interactive): JSX conserve. La
// periode est tenue par le parent, qui relit les encaissements. Sans ses
// container queries (interdites par le lint admin): la carte n'atteignait jamais
// les 767px du selecteur a boutons, seul le menu deroulant reste. Courbe
// "monotone" et non "natural", qui passait sous zero entre deux jours vides.
import * as React from 'react';
import { Area, AreaChart, CartesianGrid, XAxis } from 'recharts';

import { useLocale, useTranslations } from 'next-intl';

import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { ChartDataPoint, ChartPeriod } from '@/types/command-center.types';
import { BUTTON_SIZE } from './format';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface ChartAreaInteractiveProps {
  data: ChartDataPoint[];
  period: ChartPeriod;
  onPeriodChange: (period: ChartPeriod) => void;
  isLoading: boolean;
  /** Devises differentes: aucun total n'aurait de sens. */
  mixedCurrencies: boolean;
  failed: boolean;
  truncated: boolean;
  onRetry: () => void;
}

export function ChartAreaInteractive({
  data,
  period,
  onPeriodChange,
  isLoading,
  mixedCurrencies,
  failed,
  truncated,
  onRetry,
}: ChartAreaInteractiveProps) {
  const t = useTranslations('admin.tenants.commandCenter.chart');
  const locale = useLocale();
  const isMobile = useIsMobile();
  const chartConfig = {
    surplace: { label: t('dineIn'), color: 'var(--primary)' },
    emporter: { label: t('takeaway'), color: 'var(--muted-foreground)' },
  } satisfies ChartConfig;

  React.useEffect(() => {
    if (isMobile) {
      onPeriodChange('7d');
    }
  }, [isMobile, onPeriodChange]);

  const setTimeRange = (value: string) => {
    if (value === '90d' || value === '30d' || value === '7d') onPeriodChange(value);
  };
  const dayLabel = (value: string) =>
    new Date(value).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

  let message: string | null = null;
  if (mixedCurrencies) message = t('mixedCurrencies');
  else if (failed && data.length === 0) message = t('unavailable');
  else if (!isLoading && data.every((d) => d.surplace === 0 && d.emporter === 0)) {
    message = t('empty');
  }

  return (
    <Card className="flex min-h-0 min-w-0 flex-col overflow-hidden md:col-span-2">
      <CardHeader>
        <CardTitle>
          <h2>{t('title')}</h2>
        </CardTitle>
        <CardDescription>
          <span className="hidden xl:block">{t(`description.${period}`)}</span>
          <span className="xl:hidden">{t(`period.${period}`)}</span>
          {failed && data.length > 0 && (
            <span className="block text-status-warning">{t('notRefreshed')}</span>
          )}
          {truncated && <span className="block text-status-warning">{t('truncated')}</span>}
        </CardDescription>
        <CardAction>
          <Select value={period} onValueChange={setTimeRange}>
            <SelectTrigger
              className="flex w-40 **:data-[slot=select-value]:block **:data-[slot=select-value]:truncate"
              aria-label={t('periodLabel')}
            >
              <SelectValue placeholder={t('period.30d')} />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="90d" className="rounded-lg">
                {t('period.90d')}
              </SelectItem>
              <SelectItem value="30d" className="rounded-lg">
                {t('period.30d')}
              </SelectItem>
              <SelectItem value="7d" className="rounded-lg">
                {t('period.7d')}
              </SelectItem>
            </SelectContent>
          </Select>
        </CardAction>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 px-2 pt-2 sm:px-6">
        {message ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
            {message}
            {failed && !mixedCurrencies && (
              <Button variant="outline" className={BUTTON_SIZE} onClick={onRetry}>
                {t('retry')}
              </Button>
            )}
          </div>
        ) : isLoading ? (
          <Skeleton className="h-full min-h-40 w-full" aria-label={t('loading')} />
        ) : (
          <ChartContainer config={chartConfig} className="aspect-auto h-full min-h-40 w-full">
            <AreaChart data={data}>
              <defs>
                <linearGradient id="fillSurplace" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-surplace)" stopOpacity={1.0} />
                  <stop offset="95%" stopColor="var(--color-surplace)" stopOpacity={0.1} />
                </linearGradient>
                <linearGradient id="fillEmporter" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-emporter)" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="var(--color-emporter)" stopOpacity={0.1} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={32}
                tickFormatter={dayLabel}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    labelFormatter={(value) => dayLabel(String(value))}
                    indicator="dot"
                  />
                }
              />
              <Area
                dataKey="emporter"
                type="monotone"
                fill="url(#fillEmporter)"
                stroke="var(--color-emporter)"
                stackId="a"
              />
              <Area
                dataKey="surplace"
                type="monotone"
                fill="url(#fillSurplace)"
                stroke="var(--color-surplace)"
                stackId="a"
              />
            </AreaChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

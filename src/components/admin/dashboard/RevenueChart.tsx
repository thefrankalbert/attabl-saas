'use client';

import { useMemo, useState } from 'react';
import { ChartHistogramIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { groupByWeek } from '@/lib/dashboard/week-buckets';
import type { DashboardChannelSeries } from '@/types/dashboard.types';
import type { DashboardRange } from '@/lib/dashboard/range';

type RangeKey = 'quarter' | 'month' | 'week';

/** Pastille active sur fond muted, comme la TabsList d'origine (contraste AA en clair et en sombre). */
const RANGE_ITEM =
  'rounded-sm px-3 hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground';

interface RevenueChartLabels {
  title: string;
  /** Shown in place of the chart when the selected range has no sales */
  empty: string;
  surplace: string;
  emporter: string;
  range90d: string;
  /** Nom accessible du choix de periode (sans panneaux: groupe de bascules, pas d'onglets). */
  rangeGroup: string;
  range30d: string;
  range7d: string;
  /** Mention ajoutee a l'infobulle d'une semaine vue en partie. */
  partialWeek: string;
  /** "Semaine du 1er decembre": recoit la date deja formatee. */
  weekOf: (date: string) => string;
}

interface RevenueChartProps {
  series: DashboardChannelSeries;
  formatValue: (n: number) => string;
  locale: string;
  labels: RevenueChartLabels;
  /** Periode du selecteur de l'en-tete: le graphique la suit (7 ou 30 jours). */
  headerRange?: DashboardRange;
}

interface ChartBar {
  /** AAAA-MM-JJ (le lundi pour une barre de semaine). */
  date: string;
  surplace: number;
  emporter: number;
  partial?: boolean;
}

/** Date AAAA-MM-JJ formatee sans passer par un fuseau (pas de decalage d'un jour). */
function formatDay(date: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
    ...options,
    timeZone: 'UTC',
  });
}

/** "1er decembre" en francais pour le premier du mois, "5 decembre" sinon (jamais de fuseau). */
function dayMonth(date: string, locale: string): string {
  const day = Number(date.split('-')[2]);
  if (day === 1 && locale.toLowerCase().startsWith('fr')) {
    return `1er ${formatDay(date, locale, { month: 'long' })}`;
  }
  return formatDay(date, locale, { day: 'numeric', month: 'long' });
}

/** La derniere barre est en cours (aujourd'hui, semaine courante): la mise en avant va a l'avant-derniere. */
const lastComplete = (n: number) => Math.max(0, n - 2);

export function RevenueChart({
  series,
  formatValue,
  locale,
  labels,
  headerRange,
}: RevenueChartProps) {
  // Le choix fait sur le graphique vaut tant que la periode d'en-tete ne change pas.
  const followed: RangeKey =
    headerRange === undefined ? 'quarter' : headerRange === '30d' ? 'month' : 'week';
  const [picked, setPicked] = useState<{ header?: DashboardRange; range: RangeKey }>();
  const range = picked && picked.header === headerRange ? picked.range : followed;
  // 7 jours: une barre par jour. 30 et 90 jours: une barre par semaine (lundi au
  // dimanche), la premiere et la derniere pouvant etre partielles.
  const data: ChartBar[] = useMemo(
    () => (range === 'week' ? (series.week ?? []) : groupByWeek(series[range] ?? [])),
    [series, range],
  );
  const [activeByRange, setActiveByRange] = useState<Partial<Record<RangeKey, number>>>({});
  // Barre mise en avant (couleur pleine); l'infobulle, elle, ne s'ouvre qu'au survol.
  const active = Math.min(activeByRange[range] ?? lastComplete(data.length), data.length - 1);

  const config: ChartConfig = useMemo(
    () => ({
      surplace: { label: labels.surplace, color: 'var(--c-surplace)' },
      emporter: {
        label: labels.emporter,
        color: 'var(--c-emporter)',
      },
    }),
    [labels.surplace, labels.emporter],
  );

  const total = useMemo(() => data.reduce((sum, b) => sum + b.surplace + b.emporter, 0), [data]);
  const hasData = total > 0;

  const tickLabel = (date: string) =>
    range === 'week'
      ? formatDay(date, locale, { weekday: 'short' })
      : formatDay(date, locale, { day: 'numeric', month: 'short' });

  const compact = useMemo(
    () => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }),
    [locale],
  );

  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <HugeiconsIcon
            icon={ChartHistogramIcon}
            size={16}
            strokeWidth={1.5}
            className="text-muted-foreground"
          />
          {labels.title}
        </CardTitle>
        <div className="ml-auto flex items-center gap-2">
          <ToggleGroup
            type="single"
            size="sm"
            value={range}
            onValueChange={(v) => v && setPicked({ header: headerRange, range: v as RangeKey })}
            aria-label={labels.rangeGroup}
            className="h-10 rounded-md bg-muted p-1 text-muted-foreground"
          >
            <ToggleGroupItem value="week" className={RANGE_ITEM}>
              {labels.range7d}
            </ToggleGroupItem>
            <ToggleGroupItem value="month" className={RANGE_ITEM}>
              {labels.range30d}
            </ToggleGroupItem>
            <ToggleGroupItem value="quarter" className={RANGE_ITEM}>
              {labels.range90d}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="mb-3 flex gap-4 text-xs text-muted-foreground">
          {(['surplace', 'emporter'] as const).map((key) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-[2px] border border-app-border"
                style={{ background: config[key].color }}
                aria-hidden
              />
              {config[key].label}
            </span>
          ))}
        </div>
        {hasData ? (
          <ChartContainer
            key={range}
            config={config}
            className="aspect-auto h-[240px] w-full sm:h-[280px]"
          >
            <BarChart
              data={data}
              margin={{ left: 0, right: 0, top: 8 }}
              onMouseMove={(state) => {
                const i = Number(state?.activeTooltipIndex);
                if (Number.isFinite(i)) setActiveByRange((prev) => ({ ...prev, [range]: i }));
              }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                minTickGap={12}
                tickFormatter={tickLabel}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(v: number) => (v ? compact.format(v) : '0')}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    indicator="dot"
                    labelFormatter={(_value, payload) => {
                      const bar = payload?.[0]?.payload as ChartBar | undefined;
                      if (!bar) return '';
                      if (range === 'week') {
                        return `${formatDay(bar.date, locale, { weekday: 'long' })} ${dayMonth(bar.date, locale)}`;
                      }
                      // 30 et 90 jours: une barre = une semaine commencant ce lundi.
                      const label = labels.weekOf(dayMonth(bar.date, locale));
                      return bar.partial ? `${label} (${labels.partialWeek})` : label;
                    }}
                    formatter={(value, name) => (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">
                          {config[name as keyof typeof config]?.label}
                        </span>
                        <span className="font-medium tabular-nums">
                          {formatValue(Number(value))}
                        </span>
                      </div>
                    )}
                  />
                }
              />
              <Bar dataKey="surplace" stackId="a" radius={[0, 0, 6, 6]} maxBarSize={52}>
                {data.map((d, i) => (
                  <Cell
                    key={d.date}
                    fill={
                      i === active
                        ? 'var(--color-surplace)'
                        : 'color-mix(in oklch, var(--color-surplace) 50%, var(--app-card))'
                    }
                  />
                ))}
              </Bar>
              <Bar dataKey="emporter" stackId="a" radius={[6, 6, 0, 0]} maxBarSize={52}>
                {data.map((d, i) => (
                  <Cell
                    key={d.date}
                    fill={
                      i === active
                        ? 'var(--color-emporter)'
                        : 'color-mix(in oklch, var(--color-emporter) 50%, var(--app-card))'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        ) : (
          <div className="flex h-[240px] items-center justify-center text-[13px] text-muted-foreground sm:h-[280px]">
            {labels.empty}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

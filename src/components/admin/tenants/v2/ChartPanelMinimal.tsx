'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ChartDataPoint, ChartMode, ChartPeriod } from '@/types/command-center.types';

interface ChartPanelMinimalProps {
  data: ChartDataPoint[];
  mode: ChartMode;
  period: ChartPeriod;
  onModeChange: (mode: ChartMode) => void;
  onPeriodChange: (period: ChartPeriod) => void;
  isLoading?: boolean;
  /**
   * Symbole de la devise commune. `null` = restaurants en devises differentes:
   * le chiffre d'affaires additionne serait faux, seul le nombre de commandes
   * est propose (audit d'equipe du 2026-11-27, onboarding #27).
   */
  currencyLabel: string | null;
  /** Panne: rien n'est charge, ne pas affirmer qu'il n'y a rien. */
  unavailable?: boolean;
}

const W = 800;
const H = 260;
const PAD_L = 40;
const PAD_R = 8;
const PAD_T = 10;
const PAD_B = 24;

function formatMoney(v: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(v);
}

export function ChartPanelMinimal({
  data,
  mode,
  period,
  onModeChange,
  onPeriodChange,
  isLoading = false,
  currencyLabel,
  unavailable,
}: ChartPanelMinimalProps) {
  const revenueAllowed = currencyLabel !== null;
  const effectiveMode: ChartMode = revenueAllowed ? mode : 'orders';
  const t = useTranslations('admin.tenants.commandCenter');
  const tEst = useTranslations('admin.tenants.commandCenter.establishments');
  const locale = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const hasEnoughData = data.length >= 2;
  // Skeleton only when actively loading with no data yet; the empty-state
  // message below is for the loaded-but-insufficient case (data present, < 2 points).
  const showSkeleton = isLoading && data.length === 0;

  // The mode toggle (CA/Commandes) reshapes the already-fetched `data` between
  // revenue and orders via this memo - NO refetch. Only the period toggle
  // triggers a parent refetch through onPeriodChange.
  const { values, labels, paths, xFor, yFor, innerH } = useMemo(() => {
    const vals = data.map((p) => (effectiveMode === 'orders' ? p.orders : p.revenue));
    const lbls = data.map((p) => p.label);
    const iw = W - PAD_L - PAD_R;
    const ih = H - PAD_T - PAD_B;
    const max = Math.max(...vals, 1);

    const xForFn = (i: number) => PAD_L + (i / Math.max(vals.length - 1, 1)) * iw;
    const yForFn = (v: number) => PAD_T + ih - (v / max) * ih;

    const linePts =
      vals.length >= 2
        ? vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xForFn(i)} ${yForFn(v)}`).join(' ')
        : '';
    const areaPts =
      vals.length >= 2
        ? `${linePts} L ${xForFn(vals.length - 1)} ${PAD_T + ih} L ${xForFn(0)} ${PAD_T + ih} Z`
        : '';

    return {
      values: vals,
      labels: lbls,
      paths: { line: linePts, area: areaPts },
      xFor: xForFn,
      yFor: yForFn,
      innerH: ih,
    };
  }, [data, effectiveMode]);

  const tickIndices = useMemo(() => {
    if (data.length === 0) return [];
    if (data.length <= 5) return data.map((_, i) => i);
    const step = Math.max(1, Math.floor(data.length / 4));
    const set = new Set<number>([0, data.length - 1]);
    for (let i = step; i < data.length - 1; i += step) set.add(i);
    return Array.from(set).sort((a, b) => a - b);
  }, [data]);

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hostRef.current || values.length === 0) return;
    const rect = hostRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const relX = (mx / rect.width) * W;
    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < values.length; i++) {
      const d = Math.abs(xFor(i) - relX);
      if (d < best) {
        best = d;
        nearest = i;
      }
    }
    setHoverIndex(nearest);
  };

  const onLeave = () => setHoverIndex(null);

  const hovered = hoverIndex !== null ? values[hoverIndex] : null;
  const hoveredLabel = hoverIndex !== null ? labels[hoverIndex] : null;

  const periodDescriptor =
    period === 'day'
      ? t('chart.hourly')
      : period === 'week'
        ? t('chart.last7days')
        : t('chart.thisMonth');

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-[12px] border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4">
      {/* flex-wrap: a 375 px le titre etait ecrase en 3 lignes a cote des deux
          selecteurs, dont le second touchait le bord de la carte. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          className="whitespace-nowrap text-xs font-medium tracking-[0.02em]"
          style={{ color: 'var(--cc-text-2)' }}
        >
          {periodDescriptor}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={effectiveMode}
            options={[
              ...(revenueAllowed ? [{ key: 'revenue' as const, label: t('chart.revenue') }] : []),
              { key: 'orders' as const, label: t('chart.orders') },
            ]}
            onChange={onModeChange}
          />
          <Segmented
            value={period}
            options={[
              { key: 'day' as const, label: t('chart.periodDay') },
              { key: 'week' as const, label: t('chart.periodWeek') },
              { key: 'month' as const, label: t('chart.periodMonth') },
            ]}
            onChange={onPeriodChange}
          />
        </div>
      </div>

      {showSkeleton ? (
        <div
          className="h-[200px] min-h-0 flex-1 animate-pulse rounded-[8px] bg-[var(--cc-surface-2)] md:h-[240px] lg:h-[260px]"
          role="status"
          aria-label={t('chart.loading')}
        />
      ) : (
        <div
          className="relative h-[200px] min-h-0 flex-1 md:h-[240px] lg:h-[260px]"
          ref={hostRef}
          onMouseMove={onMove}
          onMouseLeave={onLeave}
        >
          {!hasEnoughData && (
            <div
              className="absolute inset-0 flex items-center justify-center text-xs"
              style={{ color: 'var(--cc-text-3)' }}
            >
              {unavailable ? '-' : t('chart.notEnoughData')}
            </div>
          )}
          <svg
            className="block h-full w-full overflow-visible"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <linearGradient id="cc-area-grad" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--cc-accent)" stopOpacity="0.18" />
                <stop offset="100%" stopColor="var(--cc-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g className="cc-chart-grid">
              {[0, 1, 2, 3].map((i) => {
                const y = PAD_T + (i / 3) * innerH;
                return <line key={i} x1={PAD_L} x2={W - PAD_R} y1={y} y2={y} />;
              })}
            </g>
            <g className="cc-chart-axis">
              {tickIndices.map((i) => (
                <text key={i} x={xFor(i)} y={H - 6} textAnchor="middle">
                  {labels[i]}
                </text>
              ))}
            </g>
            {hasEnoughData && <path d={paths.area} className="cc-chart-area" />}
            {hasEnoughData && <path d={paths.line} className="cc-chart-line" />}
            {hasEnoughData && hoverIndex !== null && hovered !== null && (
              <>
                <line
                  x1={xFor(hoverIndex)}
                  x2={xFor(hoverIndex)}
                  y1={PAD_T}
                  y2={PAD_T + innerH}
                  className="cc-crosshair-x"
                />
                <circle
                  cx={xFor(hoverIndex)}
                  cy={yFor(hovered)}
                  r={4}
                  className="cc-crosshair-dot"
                />
              </>
            )}
          </svg>

          {hoverIndex !== null && hovered !== null && (
            <div
              className={cn('cc-tooltip cc-show')}
              style={{
                left: `calc(${(xFor(hoverIndex) / W) * 100}%)`,
                top: `calc(${(yFor(hovered) / H) * 100}%)`,
              }}
            >
              <div className="cc-t-time">{hoveredLabel}</div>
              <div className="cc-t-val">
                {effectiveMode === 'orders'
                  ? `${new Intl.NumberFormat(locale).format(hovered)} ${tEst('ordersShort')}`
                  : `${formatMoney(hovered, locale)} ${currencyLabel}`}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface SegmentedProps<K extends string> {
  value: K;
  options: { key: K; label: string }[];
  onChange: (next: K) => void;
}

function Segmented<K extends string>({ value, options, onChange }: SegmentedProps<K>) {
  return (
    <div
      className="inline-flex gap-0.5 rounded-md p-0.5"
      style={{ background: 'var(--cc-surface-2)' }}
    >
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <Button
            key={opt.key}
            type="button"
            variant="ghost"
            aria-pressed={active}
            onClick={() => onChange(opt.key)}
            className={cn(
              'h-auto min-h-[44px] whitespace-nowrap rounded px-3 py-2 text-[11.5px] font-medium shadow-none',
            )}
            style={
              active
                ? {
                    background: 'var(--cc-surface)',
                    color: 'var(--cc-text)',
                    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
                  }
                : { color: 'var(--cc-text-3)' }
            }
          >
            {opt.label}
          </Button>
        );
      })}
    </div>
  );
}

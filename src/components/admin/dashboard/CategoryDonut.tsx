'use client';

import { Label, Pie, PieChart } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import type { CategorySlice } from '@/lib/dashboard/insights';

interface CategoryDonutProps {
  slices: CategorySlice[];
  /** Libelle de la tranche "Autres" (le texte ne vit pas dans les donnees mises en cache). */
  othersLabel: string;
  /** Periode affichee au centre ("Aujourd'hui", "7 derniers jours"...). */
  centerLabel: string;
  /** Total au centre, en notation compacte. */
  centerValue: string;
  formatValue: (minor: number) => string;
}

/** Anneau des ventes par categorie (graphique shadcn sur Recharts). Charge a la demande. */
export function CategoryDonut({
  slices,
  othersLabel,
  centerLabel,
  centerValue,
  formatValue,
}: CategoryDonutProps) {
  const nameOf = (s: CategorySlice) => (s.isOthers ? othersLabel : s.name);
  const config: ChartConfig = Object.fromEntries(
    slices.map((s) => [s.key, { label: nameOf(s), color: s.fill }]),
  );
  const data = slices.map((s) => ({ key: s.key, name: nameOf(s), value: s.value, fill: s.fill }));

  return (
    <ChartContainer config={config} className="mx-auto aspect-square h-[200px]">
      <PieChart>
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              hideLabel
              nameKey="key"
              formatter={(value, _name, item) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">{String(item.payload?.name)}</span>
                  <span className="font-medium tabular-nums">{formatValue(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        <Pie
          data={data}
          dataKey="value"
          nameKey="key"
          innerRadius={72}
          outerRadius={86}
          paddingAngle={5}
          cornerRadius={8}
          strokeWidth={0}
        >
          <Label
            content={({ viewBox }) => {
              if (!viewBox || !('cx' in viewBox)) return null;
              const cy = viewBox.cy ?? 0;
              return (
                <text x={viewBox.cx} y={cy} textAnchor="middle" dominantBaseline="middle">
                  <tspan x={viewBox.cx} y={cy - 10} className="fill-muted-foreground text-xs">
                    {centerLabel}
                  </tspan>
                  <tspan x={viewBox.cx} y={cy + 12} className="fill-app-text text-xl font-semibold">
                    {centerValue}
                  </tspan>
                </text>
              );
            }}
          />
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

import type { IconSvgElement } from '@hugeicons/react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import { TrendBadge } from './TrendBadge';

/** Tuile de chiffre des rapports: meme gabarit que les cartes du tableau de bord. */
export function ReportKpiCard({
  icon,
  label,
  value,
  trend,
  note,
}: {
  icon: IconSvgElement;
  label: string;
  value: string | number;
  /** Tendance en pourcentage; absente = pas de pastille. */
  trend?: number;
  note?: string | null;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row items-start gap-3 space-y-0 p-4">
        <IconTile icon={icon} />
        <div className="min-w-0 flex-1">
          <CardDescription>{label}</CardDescription>
          <CardTitle className="mt-1 flex flex-wrap items-end gap-x-2 text-2xl font-semibold leading-tight tracking-tight tabular-nums">
            <span className="whitespace-nowrap">{value}</span>
            {trend !== undefined && <TrendBadge value={trend} />}
          </CardTitle>
          {note && <p className="mt-1 text-xs text-app-text-muted tabular-nums">{note}</p>}
        </div>
      </CardHeader>
    </Card>
  );
}

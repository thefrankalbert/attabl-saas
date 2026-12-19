import type { IconSvgElement } from '@hugeicons/react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import { cn } from '@/lib/utils';
import { TrendBadge } from './TrendBadge';

/** Tuile de chiffre des rapports: meme gabarit que les cartes du tableau de bord. */
export function ReportKpiCard({
  icon,
  label,
  value,
  trend,
  note,
  valueClassName,
  compact = false,
}: {
  icon: IconSvgElement;
  label: string;
  value: string | number;
  /** Tendance en pourcentage; absente = pas de pastille. */
  trend?: number;
  note?: string | null;
  valueClassName?: string;
  /** Sur telephone: tuile d'icone masquee, marges et chiffre reduits (rangee de chiffres qui garde la place de la liste). */
  compact?: boolean;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader
        className={cn('flex-row items-start gap-3 space-y-0', compact ? 'p-3 sm:p-5' : 'p-5')}
      >
        <IconTile
          icon={icon}
          // De md a xl les trois tuiles se partagent la ligne: sans la tuile, le chiffre garde sa place.
          className={cn('md:max-xl:hidden', compact && 'max-sm:hidden')}
        />
        <div className="min-w-0 flex-1">
          <CardDescription>{label}</CardDescription>
          <CardTitle
            className={cn(
              'mt-1 flex flex-wrap items-end gap-x-2 font-semibold leading-tight tracking-tight tabular-nums',
              compact ? 'text-lg sm:text-2xl md:max-xl:text-xl' : 'text-2xl md:max-xl:text-xl',
              valueClassName,
            )}
          >
            <span className="whitespace-nowrap">{value}</span>
            {trend !== undefined && <TrendBadge value={trend} />}
          </CardTitle>
          {note && <p className="mt-1 text-xs text-app-text-muted tabular-nums">{note}</p>}
        </div>
      </CardHeader>
    </Card>
  );
}

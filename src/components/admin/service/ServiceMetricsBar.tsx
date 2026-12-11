// Composant de presentation pur: pas de hook, pas de gestionnaire.
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  Clock01Icon,
  DashboardSquare01Icon,
  PercentIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { ServiceTableVM } from './service.types';

interface Props {
  tables: ServiceTableVM[];
  avgDurationMin: number;
  /** Server-to-table assignments the average is computed over. */
  assignmentsCount: number;
  labels: {
    occupationRate: string;
    waitTime: string;
    minShort: string;
    occupiedSummary: string;
    freeSummary: string;
    reservedSummary: string;
    cleaningSummary: string;
    activeAssignments: string;
    tablesTotal: string;
    coversLabel: string;
    coversSub: string;
  };
}

function Indicator({
  icon,
  title,
  value,
  unit,
  note,
}: {
  icon: IconSvgElement;
  title: string;
  value: string;
  unit?: string;
  note: React.ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row items-center gap-2 space-y-0 pb-1">
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} className="text-app-text-muted" />
        <CardTitle className="truncate text-sm font-medium text-app-text-muted">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-2xl font-semibold tabular-nums text-app-text">
          {value}
          {unit && <span className="ml-1 text-sm font-normal text-app-text-muted">{unit}</span>}
        </p>
        {note}
      </CardContent>
    </Card>
  );
}

export function ServiceMetricsBar({ tables, avgDurationMin, assignmentsCount, labels }: Props) {
  const total = tables.length;
  const occ = tables.filter((t) => t.status === 'occupied').length;
  const free = tables.filter((t) => t.status === 'free').length;
  const reserved = tables.filter((t) => t.status === 'reserved').length;
  const cleaning = tables.filter((t) => t.status === 'cleaning').length;
  const occPct = total > 0 ? Math.round((occ / total) * 100) : 0;
  const totalCovers = tables.reduce((sum, vm) => sum + (vm.table.capacity || 0), 0);
  const occupiedCovers = tables
    .filter((t) => t.status === 'occupied')
    .reduce((sum, vm) => sum + (vm.table.capacity || 0), 0);
  const note = (text: string) => <p className="text-xs text-app-text-muted">{text}</p>;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Indicator
        icon={PercentIcon}
        title={labels.occupationRate}
        value={String(occPct)}
        unit="%"
        note={
          <>
            <Progress value={occPct} />
            {note(
              `${occ} ${labels.occupiedSummary} - ${free} ${labels.freeSummary}${reserved > 0 ? ` - ${reserved} ${labels.reservedSummary}` : ''}${cleaning > 0 ? ` - ${cleaning} ${labels.cleaningSummary}` : ''}`,
            )}
          </>
        }
      />
      <Indicator
        icon={Clock01Icon}
        title={labels.waitTime}
        value={String(avgDurationMin)}
        unit={labels.minShort}
        // Same population as the average above: assignments, not occupied tables.
        note={note(`${assignmentsCount} ${labels.activeAssignments}`)}
      />
      <Indicator
        icon={UserGroupIcon}
        title={labels.coversLabel}
        value={String(occupiedCovers)}
        unit={`/${totalCovers}`}
        note={note(labels.coversSub)}
      />
      <Indicator
        icon={DashboardSquare01Icon}
        title={labels.tablesTotal}
        value={String(total)}
        note={note(`${occ} ${labels.occupiedSummary}`)}
      />
    </div>
  );
}

'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { STATUT_META, depuis, type SalleNom, type TableApercu } from './donnees';
import { LegendeStatuts } from './partage';

function taille(couverts: number) {
  if (couverts <= 2) return 'size-16';
  if (couverts <= 4) return 'size-20';
  return 'h-20 w-28';
}

/** Placement libre: seule partie positionnee (left/top dynamiques), chaque table est un Button shadcn. */
function PlanSalle({
  salle,
  tables,
  onSelect,
  actif,
}: {
  salle: SalleNom;
  tables: TableApercu[];
  onSelect?: (t: TableApercu) => void;
  actif?: string;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
        <CardTitle className="text-base">{salle}</CardTitle>
        <LegendeStatuts />
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="w-full">
          <div className="relative h-80 min-w-[34rem]">
            {tables.map((t) => (
              <Button
                key={t.id}
                type="button"
                variant="outline"
                onClick={() => onSelect?.(t)}
                aria-label={`${t.nom}, ${STATUT_META[t.statut].label}`}
                aria-pressed={actif === t.id}
                style={{ left: `${t.x}%`, top: `${t.y}%` }}
                className={`absolute h-auto -translate-x-1/2 -translate-y-1/2 flex-col gap-0 p-1 ${taille(t.couverts)} ${
                  t.couverts <= 4 ? 'rounded-full' : 'rounded-xl'
                } ${STATUT_META[t.statut].plan} ${actif === t.id ? 'ring-2 ring-ring' : ''}`}
              >
                <span className="text-sm font-semibold">{t.id}</span>
                <span className="text-[11px] font-normal">
                  {t.statut === 'occupee'
                    ? depuis(t.depuisMin).replace('depuis ', '')
                    : `${t.couverts} pl.`}
                </span>
              </Button>
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

export function PlanLibre({
  tables,
  onSelect,
  actif,
}: {
  tables: TableApercu[];
  onSelect?: (t: TableApercu) => void;
  actif?: string;
}) {
  const salles: SalleNom[] = ['Salle', 'Terrasse'];
  return (
    <div className="space-y-4">
      {salles.map((s) => {
        const ts = tables.filter((t) => t.salle === s);
        return ts.length ? (
          <PlanSalle key={s} salle={s} tables={ts} onSelect={onSelect} actif={actif} />
        ) : null;
      })}
    </div>
  );
}

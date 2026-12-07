'use client';

import { useState } from 'react';
import { Clock, DoorOpen, Pencil, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { depuis, serveurDe, type TableApercu } from './donnees';
import {
  BarreFiltres,
  Indicateurs,
  PanneauLateral,
  ServeurAvatar,
  StatutBadge,
  ToggleVue,
  ZoneDepot,
  useFiltres,
  type Vue,
} from './partage';
import { PlanLibre } from './plan-libre';

export function CarteTable({ t }: { t: TableApercu }) {
  const serveur = serveurDe(t.serveurId);
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-2">
        <CardTitle className="truncate text-base">{t.nom}</CardTitle>
        <StatutBadge statut={t.statut} />
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="size-4" /> {t.couverts} couverts
        </p>
        {serveur ? (
          <p className="flex items-center gap-2 text-sm">
            <ServeurAvatar nom={serveur.nom} />
            <span className="truncate">{serveur.nom}</span>
          </p>
        ) : (
          <ZoneDepot />
        )}
      </CardContent>
      {t.statut === 'occupee' && (
        <CardFooter className="justify-between gap-2 p-4 pt-0">
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
            <Clock className="size-3.5" /> {depuis(t.depuisMin)}
          </span>
          <Button size="sm" variant="outline">
            <DoorOpen /> Liberer
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export function MaquetteA() {
  const f = useFiltres();
  const [vue, setVue] = useState<Vue>('grille');
  return (
    <div className="space-y-4">
      <Indicateurs tables={f.tables} />
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <BarreFiltres
            f={f}
            extra={
              <div className="flex items-center gap-2">
                {vue === 'plan' && (
                  <Button size="sm" variant="outline">
                    <Pencil /> Modifier la disposition
                  </Button>
                )}
                <ToggleVue vue={vue} onChange={setVue} />
              </div>
            }
          />
          {vue === 'grille' ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
              {f.tables.map((t) => (
                <CarteTable key={t.id} t={t} />
              ))}
            </div>
          ) : (
            <PlanLibre tables={f.tables} />
          )}
        </div>
        <PanneauLateral />
      </div>
    </div>
  );
}

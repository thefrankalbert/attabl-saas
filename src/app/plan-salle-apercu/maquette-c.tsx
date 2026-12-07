'use client';

import { useState } from 'react';
import { DoorOpen, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { depuis, serveurDe } from './donnees';
import { CarteTable } from './maquette-a';
import {
  BarreFiltres,
  IndicateursLigne,
  PanneauLateral,
  ServeurAvatar,
  StatutBadge,
  ToggleVue,
  useFiltres,
  type Vue,
} from './partage';

export function MaquetteC() {
  const f = useFiltres();
  const [vue, setVue] = useState<Vue>('plan');
  return (
    <div className="space-y-4">
      <IndicateursLigne tables={f.tables} />
      <BarreFiltres
        f={f}
        extra={<ToggleVue vue={vue} onChange={setVue} libelles={['Grille', 'Liste']} />}
      />
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {vue === 'plan' ? (
          <Card className="min-w-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Salle</TableHead>
                  <TableHead className="text-right">Couverts</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Serveur</TableHead>
                  <TableHead>Depuis</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {f.tables.map((t) => {
                  const s = serveurDe(t.serveurId);
                  return (
                    <TableRow key={t.id} className="h-14">
                      <TableCell className="font-medium">{t.nom}</TableCell>
                      <TableCell>{t.salle}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.couverts}</TableCell>
                      <TableCell>
                        <StatutBadge statut={t.statut} />
                      </TableCell>
                      <TableCell>
                        {s ? (
                          <span className="flex items-center gap-2">
                            <ServeurAvatar nom={s.nom} />
                            <span className="whitespace-nowrap">{s.nom}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Aucun</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {t.statut === 'occupee' ? depuis(t.depuisMin).replace('depuis ', '') : '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="flex justify-end gap-2">
                          {!s && (
                            <Button size="sm" variant="outline" className="border-dashed">
                              <UserPlus /> Deposer un serveur
                            </Button>
                          )}
                          {t.statut === 'occupee' && (
                            <Button size="sm" variant="outline">
                              <DoorOpen /> Liberer
                            </Button>
                          )}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 self-start">
            {f.tables.map((t) => (
              <CarteTable key={t.id} t={t} />
            ))}
          </div>
        )}
        <PanneauLateral />
      </div>
    </div>
  );
}

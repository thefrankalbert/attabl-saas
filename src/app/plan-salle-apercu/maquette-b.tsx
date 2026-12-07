'use client';

import { useState } from 'react';
import { Clock, DoorOpen, Pencil, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { COMMANDES, STATUT_META, depuis, serveurDe, type TableApercu } from './donnees';
import {
  BarreFiltres,
  IndicateursLigne,
  PanneauLateral,
  ServeurAvatar,
  StatutBadge,
  ToggleVue,
  ZoneDepot,
  useFiltres,
  type Vue,
} from './partage';
import { PlanLibre } from './plan-libre';

function DetailTable({ t }: { t: TableApercu }) {
  const serveur = serveurDe(t.serveurId);
  const commande = COMMANDES.find((c) => c.table === `${t.salle} ${t.id.slice(1)}`);
  return (
    <div className="space-y-4 px-4">
      <div className="flex items-center gap-2">
        <StatutBadge statut={t.statut} />
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="size-4" /> {t.couverts} couverts
        </span>
      </div>
      {t.statut === 'occupee' && (
        <p className="flex items-center gap-1.5 text-sm">
          <Clock className="size-4 text-muted-foreground" /> {depuis(t.depuisMin)}
        </p>
      )}
      <Separator />
      <p className="text-xs font-medium text-muted-foreground">Serveur</p>
      {serveur ? (
        <p className="flex items-center gap-2 text-sm">
          <ServeurAvatar nom={serveur.nom} className="size-8" />
          {serveur.nom}
        </p>
      ) : (
        <ZoneDepot />
      )}
      {t.commande && (
        <>
          <Separator />
          <p className="text-xs font-medium text-muted-foreground">Commande en cours</p>
          <p className="text-sm">{t.commande}</p>
          {commande && <p className="text-sm text-muted-foreground">{commande.montant}</p>}
        </>
      )}
    </div>
  );
}

export function MaquetteB({ dark }: { dark: boolean }) {
  const f = useFiltres();
  const [vue, setVue] = useState<Vue>('plan');
  const [choisie, setChoisie] = useState<TableApercu | null>(null);
  return (
    <div className="space-y-4">
      <IndicateursLigne tables={f.tables} />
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
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {vue === 'plan' ? (
          <PlanLibre tables={f.tables} onSelect={setChoisie} actif={choisie?.id} />
        ) : (
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 self-start">
            {f.tables.map((t) => (
              <Button
                key={t.id}
                variant="outline"
                onClick={() => setChoisie(t)}
                className={`h-auto flex-col gap-0.5 py-3 ${STATUT_META[t.statut].plan}`}
              >
                <span className="font-semibold">{t.nom}</span>
                <span className="text-xs font-normal">{STATUT_META[t.statut].label}</span>
              </Button>
            ))}
          </div>
        )}
        <PanneauLateral />
      </div>
      <Sheet open={choisie !== null} onOpenChange={(o) => !o && setChoisie(null)}>
        <SheetContent className={`admin-shell w-full max-w-sm ${dark ? 'dark' : ''}`}>
          {choisie && (
            <>
              <SheetHeader>
                <SheetTitle>
                  {choisie.nom} ({choisie.salle})
                </SheetTitle>
                <SheetDescription>Detail de la table selectionnee</SheetDescription>
              </SheetHeader>
              <DetailTable t={choisie} />
              <SheetFooter className="px-4">
                {choisie.statut === 'occupee' && (
                  <Button variant="outline">
                    <DoorOpen /> Liberer la table
                  </Button>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

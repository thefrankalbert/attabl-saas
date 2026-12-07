'use client';

import { useMemo, useState } from 'react';
import { Clock, LayoutGrid, Map, Search, UserPlus, Users, UtensilsCrossed } from 'lucide-react';
import { FILTER_CHIP_CLS } from '@/components/admin/shared/FilterChips';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  COMMANDES,
  SERVEURS,
  STATUT_META,
  TABLES,
  indicateurs,
  initiales,
  type SalleNom,
  type Statut,
  type TableApercu,
} from './donnees';

export type Vue = 'grille' | 'plan';
const SALLES: Array<'Tout' | SalleNom> = ['Tout', 'Salle', 'Terrasse'];

export function useFiltres() {
  const [salle, setSalle] = useState<'Tout' | SalleNom>('Tout');
  const [q, setQ] = useState('');
  const [statuts, setStatuts] = useState<string[]>([]);
  const tables = useMemo(
    () =>
      TABLES.filter(
        (t) =>
          (salle === 'Tout' || t.salle === salle) &&
          (statuts.length === 0 || statuts.includes(t.statut)) &&
          t.nom.toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [salle, q, statuts],
  );
  return { salle, setSalle, q, setQ, statuts, setStatuts, tables };
}
export type Filtres = ReturnType<typeof useFiltres>;

export function StatutBadge({ statut }: { statut: Statut }) {
  const m = STATUT_META[statut];
  return <Badge variant={m.badge}>{m.label}</Badge>;
}

export function ServeurAvatar({ nom, className }: { nom: string; className?: string }) {
  return (
    <Avatar className={className ?? 'size-7'}>
      <AvatarFallback className="text-xs">{initiales(nom)}</AvatarFallback>
    </Avatar>
  );
}

function Indicateur({
  icone,
  titre,
  valeur,
  note,
}: {
  icone: React.ReactNode;
  titre: string;
  valeur: string;
  note?: React.ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row items-center gap-2 space-y-0 pb-1">
        <span className="text-muted-foreground">{icone}</span>
        <CardTitle className="text-sm font-medium text-muted-foreground">{titre}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-2xl font-semibold tabular-nums">{valeur}</p>
        {note}
      </CardContent>
    </Card>
  );
}

/** Quatre cartes d'indicateurs, comme l'accueil du tableau de bord. */
export function Indicateurs({ tables }: { tables: TableApercu[] }) {
  const i = indicateurs(tables);
  const note = (t: string) => <p className="text-xs text-muted-foreground">{t}</p>;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Indicateur
        icone={<UtensilsCrossed className="size-4" />}
        titre="Taux d'occupation"
        valeur={`${i.taux} %`}
        note={<Progress value={i.taux} />}
      />
      <Indicateur
        icone={<Clock className="size-4" />}
        titre="Temps moyen"
        valeur={`${i.moyenne} min`}
        note={note('par table occupee')}
      />
      <Indicateur
        icone={<Users className="size-4" />}
        titre="Couverts occupes"
        valeur={String(i.couverts)}
        note={note('en ce moment')}
      />
      <Indicateur
        icone={<LayoutGrid className="size-4" />}
        titre="Tables"
        valeur={`${i.occupees} / ${i.total}`}
        note={note('occupees')}
      />
    </div>
  );
}

/** Indicateurs en ligne compacte (maquette C). */
export function IndicateursLigne({ tables }: { tables: TableApercu[] }) {
  const i = indicateurs(tables);
  const items = [
    ['Occupation', `${i.taux} %`],
    ['Temps moyen', `${i.moyenne} min`],
    ['Couverts', String(i.couverts)],
    ['Tables', `${i.occupees} / ${i.total}`],
  ];
  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-4">
        {items.map(([titre, valeur]) => (
          <div key={titre} className="min-w-0">
            <p className="text-xs text-muted-foreground">{titre}</p>
            <p className="text-lg font-semibold tabular-nums">{valeur}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function ToggleVue({
  vue,
  onChange,
  libelles = ['Grille', 'Plan'],
}: {
  vue: Vue;
  onChange: (v: Vue) => void;
  libelles?: [string, string];
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={vue}
      onValueChange={(v) => v && onChange(v as Vue)}
      aria-label="Affichage"
    >
      <ToggleGroupItem value="grille" className={FILTER_CHIP_CLS}>
        <LayoutGrid /> {libelles[0]}
      </ToggleGroupItem>
      <ToggleGroupItem value="plan" className={FILTER_CHIP_CLS}>
        <Map /> {libelles[1]}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

/** Onglets des salles avec compteurs, recherche et filtres Libre / Occupee. */
export function BarreFiltres({ f, extra }: { f: Filtres; extra?: React.ReactNode }) {
  const compte = (s: string) => TABLES.filter((t) => s === 'Tout' || t.salle === s).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={f.salle}
          onValueChange={(v) => f.setSalle(v as 'Tout' | SalleNom)}
          className="max-w-full"
        >
          <TabsList>
            {SALLES.map((s) => (
              <TabsTrigger key={s} value={s} className="gap-1.5">
                {s}
                <Badge variant="secondary" className="px-1.5 py-0">
                  {compte(s)}
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="ml-auto">{extra}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={f.q}
            onChange={(e) => f.setQ(e.target.value)}
            placeholder="Chercher une table"
            className="pl-8"
            aria-label="Chercher une table"
          />
        </div>
        <ToggleGroup
          type="multiple"
          variant="outline"
          size="sm"
          value={f.statuts}
          onValueChange={f.setStatuts}
          aria-label="Filtrer par statut"
        >
          <ToggleGroupItem value="libre" className={FILTER_CHIP_CLS}>
            Libre
          </ToggleGroupItem>
          <ToggleGroupItem value="occupee" className={FILTER_CHIP_CLS}>
            Occupee
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  );
}

export function LegendeStatuts() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(Object.keys(STATUT_META) as Statut[]).map((s) => (
        <StatutBadge key={s} statut={s} />
      ))}
    </div>
  );
}

export function ZoneDepot() {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="w-full border-dashed text-muted-foreground"
    >
      <UserPlus /> Deposer un serveur ici
    </Button>
  );
}

/** Panneau Serveurs / Commandes (maquettes A et B). */
export function PanneauLateral() {
  const groupe = (en: boolean) => SERVEURS.filter((s) => s.enService === en);
  return (
    <Card className="min-w-0">
      <CardContent className="p-3">
        <Tabs defaultValue="serveurs">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="serveurs">Serveurs</TabsTrigger>
            <TabsTrigger value="commandes">Commandes</TabsTrigger>
          </TabsList>
          <TabsContent value="serveurs" className="mt-3 space-y-3">
            {[true, false].map((en) => (
              <div key={String(en)} className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {en ? 'En service' : 'Disponibles'} ({groupe(en).length})
                </p>
                {groupe(en).map((s) => (
                  <Card key={s.id} className="flex items-center gap-2.5 p-2 shadow-none">
                    <ServeurAvatar nom={s.nom} className="size-8" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.nom}</p>
                      <p className="truncate text-xs text-muted-foreground">{s.poste}</p>
                    </div>
                    <Badge variant={en ? 'success' : 'secondary'}>
                      {TABLES.filter((t) => t.serveurId === s.id).length} tables
                    </Badge>
                  </Card>
                ))}
                <Separator />
              </div>
            ))}
          </TabsContent>
          <TabsContent value="commandes" className="mt-3 space-y-2">
            {COMMANDES.map((c) => (
              <Card key={c.id} className="flex items-center gap-2 p-2 shadow-none">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {c.id} - {c.table}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.montant}, il y a {c.depuisMin} min
                  </p>
                </div>
                <Badge
                  variant={
                    c.etat === 'Prete' ? 'success' : c.etat === 'Servie' ? 'secondary' : 'warning'
                  }
                >
                  {c.etat}
                </Badge>
              </Card>
            ))}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

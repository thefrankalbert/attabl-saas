'use client';

import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { FILTER_CHIP_CLS } from '@/components/admin/shared/FilterChips';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { MaquetteA } from './maquette-a';
import { MaquetteB } from './maquette-b';
import { MaquetteC } from './maquette-c';

type Id = 'a' | 'b' | 'c';

export function ApercuClient({
  maquetteInitiale,
  sombreInitial,
}: {
  maquetteInitiale: Id;
  sombreInitial: boolean;
}) {
  const [m, setM] = useState<Id>(maquetteInitiale);
  const [sombre, setSombre] = useState(sombreInitial);

  const maj = (id: Id, dark: boolean) => {
    const url = new URL(window.location.href);
    url.searchParams.set('m', id);
    url.searchParams.set('theme', dark ? 'dark' : 'light');
    window.history.replaceState(null, '', url);
  };

  return (
    <div
      data-defilement-voulu
      className={`admin-shell h-dvh overflow-y-auto bg-background text-foreground ${sombre ? 'dark' : ''}`}
    >
      <div className="mx-auto w-full max-w-[90rem] space-y-4 px-4 py-4 sm:px-6">
        <header className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold">Salle et service</h1>
            <p className="text-sm text-muted-foreground">
              Apercu temporaire : trois directions pour le plan de salle.
            </p>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={sombre ? 'dark' : 'light'}
            onValueChange={(v) => {
              if (!v) return;
              setSombre(v === 'dark');
              maj(m, v === 'dark');
            }}
            aria-label="Theme"
          >
            <ToggleGroupItem value="light" className={FILTER_CHIP_CLS}>
              <Sun /> Clair
            </ToggleGroupItem>
            <ToggleGroupItem value="dark" className={FILTER_CHIP_CLS}>
              <Moon /> Sombre
            </ToggleGroupItem>
          </ToggleGroup>
        </header>
        <Tabs
          value={m}
          onValueChange={(v) => {
            setM(v as Id);
            maj(v as Id, sombre);
          }}
          className="space-y-4"
        >
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="a">A. Cartes nettes</TabsTrigger>
            <TabsTrigger value="b">B. Plan de salle visuel</TabsTrigger>
            <TabsTrigger value="c">C. Liste de service</TabsTrigger>
          </TabsList>
          <TabsContent value="a">
            <MaquetteA />
          </TabsContent>
          <TabsContent value="b">
            <MaquetteB dark={sombre} />
          </TabsContent>
          <TabsContent value="c">
            <MaquetteC />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

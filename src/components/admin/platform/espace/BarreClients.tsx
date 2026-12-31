'use client';

import {
  Add01Icon,
  ArrowDown01Icon,
  FilterHorizontalIcon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { compterGroupes, formuleDe, GROUPES, type Client, type Filtres } from './client';
import { CREUX, DISCRET } from './morceaux';
import { changer, type EtatListe } from './use-liste';
import { useMots } from './use-mots';

const TOUTES = 'toutes';
const FILTRE = 'gap-1.5 text-[13px] font-normal max-lg:h-11 max-lg:flex-1 max-lg:text-sm';
const CHOIX = 'min-h-9 cursor-pointer max-lg:min-h-11';

/** Recherche, etat, formule et "Nouveau client". */
export function BarreClients({
  clients,
  etat,
  onEtat,
  onNouveau,
}: {
  clients: Client[];
  etat: EtatListe;
  onEtat: (etat: EtatListe) => void;
  onNouveau: () => void;
}) {
  const { t, planName } = useMots();
  const nombres = compterGroupes(clients);
  // "A verifier" n'a sa place que s'il y a quelque chose a verifier.
  const groupes = GROUPES.filter((g) => g !== 'unknown' || nombres.unknown > 0);
  const etats = [
    { id: 'tous' as const, nombre: clients.length },
    ...groupes.map((id) => ({ id, nombre: nombres[id] })),
  ];
  const formules = [...new Set(clients.map(formuleDe))].sort();
  const nomFormule = (cle: string) => planName(cle === 'inconnue' ? null : cle);
  const filtrer = (f: Partial<Filtres>) => onEtat(changer(etat, f));
  const choisirEtat = (id: string) => {
    const choisi = etats.find((e) => e.id === id);
    if (choisi) filtrer({ groupe: choisi.id });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 xl:max-w-72">
        <HugeiconsIcon
          icon={Search01Icon}
          strokeWidth={1.8}
          className="pointer-events-none absolute left-[11px] top-1/2 size-4 -translate-y-1/2 text-app-text-muted"
          aria-hidden
        />
        <Input
          type="search"
          value={etat.recherche}
          onChange={(e) => filtrer({ recherche: e.target.value })}
          placeholder={t('liste.chercher')}
          aria-label={t('liste.chercher')}
          className={cn(
            CREUX,
            'h-9 pl-[34px] pr-2 text-base max-lg:h-11 max-lg:placeholder:text-sm md:text-base lg:text-[13px]',
          )}
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={onNouveau}
        className={cn(DISCRET, 'lg:hidden')}
        aria-label={t('liste.nouveau')}
      >
        <HugeiconsIcon icon={Add01Icon} />
      </Button>
      <ToggleGroup
        type="single"
        value={etat.groupe}
        // Retoucher l'etat choisi ne vide pas le filtre : "Tous" est la pour cela.
        onValueChange={choisirEtat}
        aria-label={t('liste.etat')}
        className="gap-0.5 rounded-lg border border-foreground/10 bg-foreground/[0.03] p-0.5 dark:border-foreground/[0.07] max-xl:hidden"
      >
        {etats.map((e) => (
          <ToggleGroupItem
            key={e.id}
            value={e.id}
            className="h-8 min-w-0 flex-none gap-1.5 rounded-md px-2.5 text-[13px] font-normal text-app-text-secondary hover:bg-foreground/[0.05] hover:text-app-text data-[state=on]:bg-app-card data-[state=on]:font-medium data-[state=on]:text-app-text data-[state=on]:shadow-[0_1px_2px_0_rgb(16_24_40/0.12)] dark:data-[state=on]:bg-foreground/[0.09] dark:data-[state=on]:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.07)]"
          >
            {t(`liste.groupes.${e.id}`)}
            <span className="font-mono text-xs text-app-text-muted">{e.nombre}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <span className="hidden max-lg:block max-lg:h-0 max-lg:basis-full" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={cn(DISCRET, FILTRE, 'xl:hidden')}>
            <span className="truncate">
              {t('liste.etatChoisi', { etat: t(`liste.groupes.${etat.groupe}`).toLowerCase() })}
            </span>
            <HugeiconsIcon icon={ArrowDown01Icon} className="text-app-text-muted" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuRadioGroup value={etat.groupe} onValueChange={choisirEtat}>
            {etats.map((e) => (
              <DropdownMenuRadioItem key={e.id} value={e.id} className={CHOIX}>
                {t(`liste.groupes.${e.id}`)}
                <span className="ml-auto font-mono text-xs text-app-text-muted">{e.nombre}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={cn(DISCRET, FILTRE)}>
            <HugeiconsIcon icon={FilterHorizontalIcon} className="text-app-text-muted" />
            <span className="truncate">
              {etat.formule
                ? t('liste.formuleChoisie', { formule: nomFormule(etat.formule) })
                : t('liste.formule')}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuRadioGroup
            value={etat.formule ?? TOUTES}
            onValueChange={(f) => filtrer({ formule: f === TOUTES ? null : f })}
          >
            <DropdownMenuRadioItem value={TOUTES} className={CHOIX}>
              {t('liste.formules')}
            </DropdownMenuRadioItem>
            {formules.map((f) => (
              <DropdownMenuRadioItem key={f} value={f} className={CHOIX}>
                {nomFormule(f)}
                <span className="ml-auto font-mono text-xs text-app-text-muted">
                  {clients.filter((c) => formuleDe(c) === f).length}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="sm"
        onClick={onNouveau}
        className={cn(DISCRET, 'ml-auto gap-1.5 text-[13px] max-lg:hidden')}
      >
        <HugeiconsIcon icon={Add01Icon} className="text-app-text-muted" />
        {t('liste.nouveau')}
      </Button>
    </div>
  );
}

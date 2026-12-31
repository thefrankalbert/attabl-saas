'use client';

import { useEffect, useState } from 'react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { correspond, type Client } from './client';
import { useEspace } from './contexte';
import { CROIX, EtatBadge, Initiales } from './morceaux';
import { useMots } from './use-mots';
import { useFocusReturn } from '../use-focus-return';

/** Ouverte ou non, et Cmd+K. Jamais par-dessus une autre fenetre, comme un paiement en saisie. */
export function useRaccourciRecherche() {
  const etat = useState(false);
  const setOuverte = etat[1];
  useEffect(() => {
    const basculer = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      const occupe = document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
      setOuverte((ouverte) => !ouverte && !occupe);
    };
    window.addEventListener('keydown', basculer);
    return () => window.removeEventListener('keydown', basculer);
  }, [setOuverte]);
  return etat;
}

/** Trouver un client et ouvrir sa fiche, au clavier ou au doigt. */
export function Recherche({
  clients,
  open,
  onOpenChange,
}: {
  clients: Client[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const focusReturn = useFocusReturn();
  const { t } = useMots();
  const { ouvrirFiche } = useEspace();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...focusReturn}
        className={cn(
          CROIX,
          'gap-0 overflow-hidden p-0 sm:max-w-[520px] [&_[cmdk-input-wrapper]]:border-app-border [&_[cmdk-input-wrapper]]:pr-12',
        )}
      >
        <DialogTitle className="sr-only">{t('recherche.titre')}</DialogTitle>
        <DialogDescription className="sr-only">{t('recherche.aide')}</DialogDescription>
        <Resultats
          clients={clients}
          onChoix={(id) => {
            onOpenChange(false);
            ouvrirFiche(id);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Le filtre de la page Clients, pas celui, approche, du composant : "zzz" y trouvait des noms. */
function Resultats({ clients, onChoix }: { clients: Client[]; onChoix: (id: string) => void }) {
  const { t } = useMots();
  const [texte, setTexte] = useState('');
  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={texte}
        onValueChange={setTexte}
        placeholder={t('recherche.titre')}
        className="h-12 max-md:text-base"
      />
      <CommandList className="max-h-[min(360px,60dvh)]">
        <CommandEmpty>{t('recherche.rien')}</CommandEmpty>
        <CommandGroup>
          {clients
            .filter((c) => correspond(c, texte))
            .map((c) => (
              <CommandItem
                key={c.id}
                value={c.id}
                onSelect={() => onChoix(c.id)}
                className="min-h-12 gap-3"
              >
                <Initiales nom={c.nom} />
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-[13px] font-medium"
                    title={c.nom}
                    data-troncature-voulue=""
                  >
                    {c.nom}
                  </span>
                  <span className="block truncate text-xs text-app-text-muted">
                    {c.ville ?? t('villeInconnue')}
                  </span>
                </span>
                <EtatBadge etat={c.etat} />
              </CommandItem>
            ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

'use client';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { Client } from './client';
import { useEspace } from './contexte';
import { EtatBadge, Initiales } from './morceaux';
import { useMots } from './use-mots';
import { useFocusReturn } from '../use-focus-return';

const sansAccent = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');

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
        className="gap-0 overflow-hidden p-0 sm:max-w-[520px] [&_[cmdk-input-wrapper]]:border-app-border [&_[cmdk-input-wrapper]]:pr-12"
      >
        <DialogTitle className="sr-only">{t('recherche.titre')}</DialogTitle>
        <DialogDescription className="sr-only">{t('recherche.aide')}</DialogDescription>
        <Command>
          <CommandInput placeholder={t('recherche.titre')} className="h-12 max-md:text-base" />
          <CommandList className="max-h-[min(360px,60dvh)]">
            <CommandEmpty>{t('recherche.rien')}</CommandEmpty>
            <CommandGroup>
              {clients.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.id}
                  keywords={[c.nom, c.ville ?? '', c.tenant.slug].flatMap((m) => [
                    m,
                    sansAccent(m),
                  ])}
                  onSelect={() => {
                    onOpenChange(false);
                    ouvrirFiche(c.id);
                  }}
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
                      {c.ville ?? c.tenant.slug}
                    </span>
                  </span>
                  <EtatBadge etat={c.etat} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

'use client';

import { Add01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BarreClients } from './BarreClients';
import type { Client } from './client';
import { useEspace } from './contexte';
import { ListeClients } from './ListeClients';
import { ACCENT, Carte, DISCRET, Illisible, PETIT } from './morceaux';
import { PiedTable, TableClients } from './TableClients';
import { LISTE_VIDE, PAR_PAGE, useListe, type EtatListe } from './use-liste';
import { useMots } from './use-mots';

/** Ce qui manque a la liste : chaque lecture ratee se dit, jamais comme un "aucun". */
export interface Lectures {
  tenants: boolean;
  echeances: boolean;
  comptes: boolean;
  activations: boolean;
  /** Plus d'activations en attente que la console n'en verifie. */
  activationsCoupees: boolean;
}

export function PageClients({
  clients,
  etat,
  onEtat,
  enAttente,
  lectures,
  onNouveau,
}: {
  clients: Client[];
  etat: EtatListe;
  onEtat: (etat: EtatListe) => void;
  enAttente: Record<string, string>;
  lectures: Lectures;
  onNouveau: () => void;
}) {
  const { t } = useMots();
  const { pending } = useEspace();
  const table = useListe(clients, etat, onEtat);
  const trouves = table.getPrePaginationRowModel().rows.map((r) => r.original);

  if (!lectures.tenants) {
    return (
      <div className="p-4 md:p-5">
        <Carte className="p-4">
          <Illisible quoi={t('illisible.clients')} />
        </Carte>
      </div>
    );
  }
  const vide = clients.length === 0 ? 'personne' : trouves.length === 0 ? 'rien' : null;
  return (
    <div className="flex flex-col gap-3 p-4 md:gap-4 md:p-5 xl:min-h-full">
      <BarreClients clients={clients} etat={etat} onEtat={onEtat} onNouveau={onNouveau} />
      <Manques lectures={lectures} />
      {vide && (
        <Carte className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <p className="text-sm font-medium">{t(`liste.${vide}`)}</p>
          {vide === 'personne' ? (
            <Button onClick={onNouveau} className={cn(ACCENT, 'gap-1.5 text-[13px] max-lg:h-11')}>
              <HugeiconsIcon icon={Add01Icon} />
              {t('liste.nouveau')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => onEtat({ ...LISTE_VIDE, tri: etat.tri })}
              className={cn(DISCRET, 'text-[13px] max-lg:h-11')}
            >
              {t('liste.effacer')}
            </Button>
          )}
        </Carte>
      )}
      {!vide && (
        <>
          <Carte
            aria-busy={pending}
            className={cn(
              'flex flex-1 flex-col transition-opacity max-lg:hidden',
              pending && 'opacity-60',
            )}
          >
            <TableClients table={table} enAttente={enAttente} />
            <PiedTable table={table} />
          </Carte>
          <Carte
            aria-busy={pending}
            className={cn('transition-opacity lg:hidden', pending && 'opacity-60')}
          >
            <ListeClients
              clients={trouves}
              montres={etat.montres}
              enAttente={enAttente}
              onSuite={() => onEtat({ ...etat, montres: etat.montres + PAR_PAGE })}
            />
          </Carte>
        </>
      )}
    </div>
  );
}

function Manques({ lectures }: { lectures: Lectures }) {
  const { t } = useMots();
  return (
    <>
      {!lectures.echeances && <Illisible quoi={t('illisible.echeancesListe')} />}
      {!lectures.comptes && <Illisible quoi={t('illisible.comptes')} />}
      {!lectures.activations && <Illisible quoi={t('illisible.activations')} />}
      {lectures.activationsCoupees && (
        <p className={cn('text-app-text-muted', PETIT)}>{t('liste.activationsCoupees')}</p>
      )}
    </>
  );
}

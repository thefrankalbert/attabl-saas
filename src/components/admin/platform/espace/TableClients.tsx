'use client';

import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import type { Table as TableTanstack } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { RowMenu } from '../due-dates/RowMenu';
import { BoutonGeste } from './BoutonGeste';
import { partRestante, type Client } from './client';
import { useEspace } from './contexte';
import { DISCRET, EtatBadge, FILET, Initiales, Montant, Periode } from './morceaux';
import { PAR_PAGE, type ColonneTriable } from './use-liste';
import { useMots } from './use-mots';

const TETE = 'h-10 text-xs font-medium uppercase tracking-wider text-app-text-muted';
const SENS = { asc: 'ascending', desc: 'descending' } as const;

/** L'ordinateur : dix clients par page, tries par priorite tant qu'on ne touche a rien. */
export function TableClients({
  table,
  enAttente,
}: {
  table: TableTanstack<Client>;
  /** Activations en attente : id vers date du dernier lien. */
  enAttente: Record<string, string>;
}) {
  const { t } = useMots();
  return (
    <Table>
      <TableHeader>
        <TableRow className={cn(FILET, 'hover:bg-transparent')}>
          <Tete table={table} colonne="nom" className="pl-4" />
          <TableHead className={TETE}>{t('liste.colonnes.etat')}</TableHead>
          <TableHead className={cn(TETE, 'max-xl:hidden')}>{t('liste.colonnes.formule')}</TableHead>
          <Tete table={table} colonne="echeance" />
          <Tete table={table} colonne="paiement" className="max-xl:hidden" />
          <TableHead className={cn(TETE, 'pr-4 text-right')}>{t('liste.colonnes.geste')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map(({ original }) => (
          <Ligne key={original.id} client={original} enAttente={original.id in enAttente} />
        ))}
      </TableBody>
    </Table>
  );
}

/** Une tete triable : un clic trie, un autre inverse, un troisieme rend l'ordre de priorite. */
function Tete({
  table,
  colonne,
  className,
}: {
  table: TableTanstack<Client>;
  colonne: ColonneTriable;
  className?: string;
}) {
  const { t } = useMots();
  const col = table.getColumn(colonne);
  const sens = col?.getIsSorted() || null;
  const priorite = table.getState().sorting.length === 0 && colonne === 'echeance';
  const icone =
    sens === 'asc' ? ArrowUp01Icon : sens === 'desc' ? ArrowDown01Icon : ArrowUpDownIcon;
  return (
    <TableHead className={cn(TETE, className)} aria-sort={sens ? SENS[sens] : 'none'}>
      <Button
        variant="ghost"
        onClick={col?.getToggleSortingHandler()}
        title={t(priorite ? 'liste.parPriorite' : 'liste.trier')}
        className={cn(
          'group -mx-1 h-7 gap-1 rounded-md px-1 text-xs font-medium uppercase tracking-wider text-app-text-muted hover:bg-foreground/[0.06]',
          (sens || priorite) && 'text-app-text-secondary',
        )}
      >
        {t(`liste.colonnes.${colonne}`)}
        <HugeiconsIcon
          icon={icone}
          className={cn(
            '!size-3',
            !sens &&
              !priorite &&
              'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
          )}
          aria-hidden
        />
      </Button>
    </TableHead>
  );
}

function Ligne({ client, enAttente }: { client: Client; enAttente: boolean }) {
  const { t, delai, periode, formule } = useMots();
  const { now, ouvrirFiche, onGeste } = useEspace();
  return (
    <TableRow
      className={cn(
        FILET,
        'h-[54px] hover:bg-foreground/[0.03] dark:border-foreground/[0.05] dark:hover:bg-foreground/[0.03]',
      )}
    >
      <TableCell className="py-0 pl-4">
        <Button
          variant="ghost"
          onClick={() => ouvrirFiche(client.id)}
          title={client.nom}
          className="h-auto w-full justify-start gap-3 rounded-md p-0 text-left font-normal hover:bg-transparent"
        >
          <Initiales nom={client.nom} />
          <span className="min-w-0">
            <span
              className="block max-w-60 truncate text-[13px] font-medium leading-[1.429] text-app-text xl:max-w-40 2xl:max-w-80"
              data-troncature-voulue=""
            >
              {client.nom}
            </span>
            <span
              className="block max-w-60 truncate text-xs text-app-text-muted xl:max-w-40 2xl:max-w-80"
              data-troncature-voulue=""
            >
              {enAttente ? (
                <span className="text-status-warning">{t('liste.activation')}</span>
              ) : (
                (client.ville ?? client.tenant.slug)
              )}
            </span>
          </span>
        </Button>
      </TableCell>
      <TableCell className="py-0">
        <EtatBadge etat={client.etat} />
      </TableCell>
      <TableCell className="whitespace-nowrap py-0 text-[13px] text-app-text-secondary max-xl:hidden">
        {formule(client)}
      </TableCell>
      <TableCell className="w-60 py-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs xl:min-w-[175px]">
          <span className="text-app-text-secondary">{periode(client)}</span>
          <span
            className={cn(
              'shrink-0 font-mono',
              client.etat === 'impaye' ? 'text-status-error' : 'text-app-text-muted',
            )}
          >
            {delai(client, true)}
          </span>
        </div>
        <Periode restant={partRestante(client, now)} className="mt-1.5" />
      </TableCell>
      <TableCell className="whitespace-nowrap py-0 max-xl:hidden">
        <DernierPaiement client={client} />
      </TableCell>
      <TableCell className="py-0 pl-1 pr-3">
        <div className="flex items-center justify-end gap-1">
          <BoutonGeste client={client} />
          <RowMenu
            due={client.due}
            tenant={client.tenant}
            now={now}
            followed={client.suivi}
            onGesture={(g) => onGeste(client, g)}
            className="size-8 text-app-text-muted"
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

function DernierPaiement({ client }: { client: Client }) {
  const { t, moyenEtDate } = useMots();
  const { lastPayment, onTrial, autoRenews } = client.due;
  const sans = onTrial ? 'essai' : autoRenews ? 'carte' : 'rien';
  return (
    <>
      <span className="block text-[13px] tabular-nums">
        {lastPayment ? (
          <Montant
            montant={lastPayment.amount}
            devise={lastPayment.currency}
            className="ml-1 text-xs text-app-text-muted"
          />
        ) : (
          t(client.suivi ? 'paiement.aucun' : 'montantInconnu')
        )}
      </span>
      <span className="block text-xs text-app-text-muted">
        {lastPayment
          ? moyenEtDate(lastPayment.method, lastPayment.date)
          : t(`paiement.${client.suivi ? sans : 'surFiche'}`)}
      </span>
    </>
  );
}

export function PiedTable({ table }: { table: TableTanstack<Client> }) {
  const { t } = useMots();
  const { pageIndex } = table.getState().pagination;
  const total = table.getPrePaginationRowModel().rows.length;
  const debut = pageIndex * PAR_PAGE;
  return (
    <footer
      className={cn(
        'mt-auto flex h-12 shrink-0 items-center justify-between border-t px-4 text-xs text-app-text-muted',
        FILET,
      )}
    >
      <span className="font-mono" aria-live="polite">
        {t('liste.montres', {
          debut: debut + 1,
          fin: Math.min(debut + PAR_PAGE, total),
          total,
        })}
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost"
          size="icon"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
          className={cn(DISCRET, 'size-8')}
          aria-label={t('liste.precedente')}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} />
        </Button>
        <span className="px-2 font-mono text-app-text-secondary">
          {pageIndex + 1} / {Math.max(1, table.getPageCount())}
        </span>
        <Button
          variant="ghost"
          size="icon"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
          className={cn(DISCRET, 'size-8')}
          aria-label={t('liste.suivante')}
        >
          <HugeiconsIcon icon={ArrowRight01Icon} />
        </Button>
      </div>
    </footer>
  );
}

// La liste des clients : ce que l'ecran retient quand on ouvre une fiche puis revient.
import {
  createColumnHelper,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import { filtrer, type Client, type Filtres } from './client';

export const PAR_PAGE = 10;

export interface EtatListe extends Filtres {
  /** Vide : range par priorite, l'ordre de `clientsDe`. */
  tri: SortingState;
  page: number;
  /** Telephone : lignes deja montrees par "Voir la suite". */
  montres: number;
}

export const LISTE_VIDE: EtatListe = {
  recherche: '',
  groupe: 'tous',
  formule: null,
  tri: [],
  page: 0,
  montres: PAR_PAGE,
};

/** Changer un filtre ou le tri ramene au debut : une page 3 vide ressemblerait a "aucun client". */
export function changer(etat: EtatListe, nouveau: Partial<Filtres & { tri: SortingState }>) {
  return { ...etat, ...nouveau, page: 0, montres: PAR_PAGE };
}

const instant = (iso: string | null | undefined) => (iso ? Date.parse(iso) : undefined);
const colonne = createColumnHelper<Client>();

const COLONNES = [
  colonne.accessor('nom', {
    id: 'nom',
    sortDescFirst: false,
    sortingFn: (a, b) => a.original.nom.localeCompare(b.original.nom, 'fr'),
  }),
  colonne.accessor((c) => instant(c.due.endsAt), {
    id: 'echeance',
    sortDescFirst: false,
    sortUndefined: 'last',
  }),
  colonne.accessor((c) => instant(c.due.lastPayment?.date), {
    id: 'paiement',
    sortDescFirst: true,
    sortUndefined: 'last',
  }),
];

export type ColonneTriable = 'nom' | 'echeance' | 'paiement';

export function useListe(clients: Client[], etat: EtatListe, onEtat: (etat: EtatListe) => void) {
  const data = filtrer(clients, etat);
  // Une fermeture ou une corbeille peut vider la derniere page.
  const pageIndex = Math.min(etat.page, Math.max(0, Math.ceil(data.length / PAR_PAGE) - 1));
  return useReactTable({
    data,
    columns: COLONNES,
    getRowId: (c) => c.id,
    state: { sorting: etat.tri, pagination: { pageIndex, pageSize: PAR_PAGE } },
    onSortingChange: (suite) =>
      onEtat(changer(etat, { tri: typeof suite === 'function' ? suite(etat.tri) : suite })),
    onPaginationChange: (suite) => {
      const avant = { pageIndex, pageSize: PAR_PAGE };
      const { pageIndex: page } = typeof suite === 'function' ? suite(avant) : suite;
      onEtat({ ...etat, page });
    },
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
}

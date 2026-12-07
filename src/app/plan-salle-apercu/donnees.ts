// Donnees fictives de la page d'apercu temporaire du plan de salle.
export type Statut = 'libre' | 'occupee' | 'reservee' | 'nettoyage';
export type SalleNom = 'Salle' | 'Terrasse';

export interface ServeurApercu {
  id: string;
  nom: string;
  poste: string;
  enService: boolean;
}

export interface TableApercu {
  id: string;
  nom: string;
  salle: SalleNom;
  couverts: number;
  statut: Statut;
  serveurId?: string;
  depuisMin?: number;
  /** Position dans le plan, en pourcentage de la carte. */
  x: number;
  y: number;
  commande?: string;
}

export interface CommandeApercu {
  id: string;
  table: string;
  montant: string;
  etat: 'En cuisine' | 'Prete' | 'Servie';
  depuisMin: number;
}

export const SERVEURS: ServeurApercu[] = [
  { id: 'aicha', nom: 'Aicha Ndiaye', poste: 'Chef de rang', enService: true },
  { id: 'ali', nom: 'Ali Mahamat', poste: 'Serveur', enService: true },
  { id: 'mariam', nom: 'Mariam Toure', poste: 'Serveuse terrasse', enService: true },
  { id: 'ibrahim', nom: 'Ibrahim Sawadogo', poste: 'Runner', enService: false },
  { id: 'fatou', nom: 'Fatou Diallo', poste: 'Serveuse', enService: false },
];

type Brut = [
  string,
  SalleNom,
  number,
  Statut,
  string | undefined,
  number | undefined,
  number,
  number,
  string?,
];

const BRUT: Brut[] = [
  ['S1', 'Salle', 2, 'occupee', 'aicha', 42, 10, 14, 'Poulet DG, 2 jus de bissap'],
  ['S2', 'Salle', 2, 'libre', undefined, undefined, 30, 14],
  ['S3', 'Salle', 4, 'occupee', 'ali', 18, 52, 14, 'Thieboudienne x3, salade'],
  ['S4', 'Salle', 4, 'reservee', undefined, undefined, 74, 14],
  ['S5', 'Salle', 4, 'libre', undefined, undefined, 10, 42],
  ['S6', 'Salle', 6, 'occupee', 'aicha', 65, 36, 42, 'Brochettes, riz gras x5'],
  ['S7', 'Salle', 6, 'nettoyage', undefined, undefined, 62, 42],
  ['S8', 'Salle', 2, 'libre', undefined, undefined, 86, 42],
  ['S9', 'Salle', 8, 'reservee', undefined, undefined, 22, 72],
  ['S10', 'Salle', 4, 'occupee', 'ali', 8, 60, 72, 'Capitaine grille, attieke'],
  ['T1', 'Terrasse', 2, 'libre', undefined, undefined, 12, 16],
  ['T2', 'Terrasse', 2, 'occupee', 'mariam', 27, 36, 16, 'Alloco, 2 bieres'],
  ['T3', 'Terrasse', 4, 'occupee', 'mariam', 51, 62, 16, 'Poisson braise x2'],
  ['T4', 'Terrasse', 4, 'libre', undefined, undefined, 86, 16],
  ['T5', 'Terrasse', 4, 'reservee', undefined, undefined, 14, 56],
  ['T6', 'Terrasse', 6, 'libre', undefined, undefined, 42, 56],
  ['T7', 'Terrasse', 2, 'nettoyage', undefined, undefined, 70, 56],
  ['T8', 'Terrasse', 6, 'occupee', 'ali', 12, 88, 70, 'Mechoui, 4 boissons'],
];

export const TABLES: TableApercu[] = BRUT.map(
  ([id, salle, couverts, statut, serveurId, depuisMin, x, y, commande]) => ({
    id,
    nom: `${salle} ${id.slice(1)}`,
    salle,
    couverts,
    statut,
    serveurId,
    depuisMin,
    x,
    y,
    commande,
  }),
);

export const COMMANDES: CommandeApercu[] = [
  { id: '#1042', table: 'Salle 3', montant: '18 500 FCFA', etat: 'En cuisine', depuisMin: 6 },
  { id: '#1041', table: 'Terrasse 2', montant: '7 000 FCFA', etat: 'Prete', depuisMin: 12 },
  { id: '#1040', table: 'Salle 1', montant: '12 000 FCFA', etat: 'Servie', depuisMin: 35 },
  { id: '#1039', table: 'Terrasse 8', montant: '26 500 FCFA', etat: 'En cuisine', depuisMin: 4 },
  { id: '#1038', table: 'Salle 6', montant: '31 000 FCFA', etat: 'Servie', depuisMin: 58 },
];

export const STATUT_META: Record<
  Statut,
  { label: string; badge: 'success' | 'info' | 'warning' | 'secondary'; plan: string }
> = {
  libre: {
    label: 'Libre',
    badge: 'success',
    plan: 'border-status-success bg-status-success-bg text-status-success',
  },
  occupee: {
    label: 'Occupee',
    badge: 'info',
    plan: 'border-status-info bg-status-info-bg text-status-info',
  },
  reservee: {
    label: 'Reservee',
    badge: 'warning',
    plan: 'border-status-warning bg-status-warning-bg text-status-warning',
  },
  nettoyage: {
    label: 'Nettoyage',
    badge: 'secondary',
    plan: 'border-border bg-muted text-muted-foreground',
  },
};

export const serveurDe = (id?: string) => SERVEURS.find((s) => s.id === id);
export const initiales = (nom: string) =>
  nom
    .split(' ')
    .map((p) => p[0])
    .join('');
export const depuis = (min?: number) => (min === undefined ? '' : `depuis ${min} min`);

export function indicateurs(tables: TableApercu[]) {
  const occ = tables.filter((t) => t.statut === 'occupee');
  const total = tables.length;
  const moy = occ.length
    ? Math.round(occ.reduce((s, t) => s + (t.depuisMin ?? 0), 0) / occ.length)
    : 0;
  return {
    taux: total ? Math.round((occ.length / total) * 100) : 0,
    moyenne: moy,
    couverts: occ.reduce((s, t) => s + t.couverts, 0),
    occupees: occ.length,
    total,
  };
}

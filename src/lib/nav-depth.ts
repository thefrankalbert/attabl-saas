/**
 * Profondeur de navigation interne, rangee dans `history.state` de chaque
 * entree d'historique (`__appDepth`): propre a l'entree, a l'onglet et au
 * restaurant, donc impossible a faire deriver par un autre site ou un autre
 * restaurant de la meme origine. Logique pure, sans acces a `window`.
 *
 * Sens: la profondeur d'une entree = nombre d'entrees internes qui la precedent.
 * "Retour" reste dans l'app si et seulement si elle est superieure a 0.
 */

const DEPTH_KEY = '__appDepth';
const LAYER_KEY = '__layer';
const MAX_VALUE = 1_000_000;

function isRecord(state: unknown): state is Record<string, unknown> {
  return typeof state === 'object' && state !== null;
}

function asCount(value: unknown, min: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= MAX_VALUE
    ? value
    : null;
}

/** Profondeur lue dans un etat d'historique, ou null si absente ou invalide. */
export function parseDepth(state: unknown): number | null {
  return isRecord(state) ? asCount(state[DEPTH_KEY], 0) : null;
}

/** Rang de couche lu dans un etat d'historique: entier positif, sinon 0. */
export function parseLayer(state: unknown): number {
  return isRecord(state) ? (asCount(state[LAYER_KEY], 1) ?? 0) : 0;
}

/** Copie de l'etat (cles de Next conservees) portant la profondeur donnee. */
export function withDepth(state: unknown, depth: number): Record<string, unknown> {
  return { ...(isRecord(state) ? state : {}), [DEPTH_KEY]: depth };
}

/**
 * Etat de l'entree d'une couche (feuille, recherche): meme URL que l'ecran, mais
 * une entree de plus, donc l'entree precedente est interne.
 */
export function layerEntryState(state: unknown, layer: number): Record<string, unknown> {
  return { ...withDepth(state, (parseDepth(state) ?? 0) + 1), [LAYER_KEY]: layer };
}

export interface DepthTrack {
  key: string;
  depth: number;
}

interface ResolveInput {
  /** Profondeur deja rangee dans l'entree courante (traversee, rechargement). */
  entry: number | null;
  /** Derniere position connue de la coque. */
  previous: DepthTrack | null;
  /** URL courante (chemin + requete). */
  key: string;
  /** Profondeur de l'entree remplacee si la coque vient d'appeler `router.replace`. */
  replaced: number | null;
  /** Entree atteinte par l'historique (popstate), pas creee par Next. */
  traversal?: boolean;
}

/** Profondeur a ranger dans une entree d'historique creee par Next (push ou replace). */
export function resolveDepth({ entry, previous, key, replaced, traversal }: ResolveInput): number {
  if (entry !== null) return entry;
  // Entree rouverte par l'historique sans profondeur (reecrite par router.refresh):
  // 0 est le repli prudent, goBack remplace alors vers l'ecran parent.
  if (traversal) return 0;
  if (previous === null) return 0;
  if (replaced !== null) return replaced;
  if (previous.key === key) return previous.depth;
  return previous.depth + 1;
}

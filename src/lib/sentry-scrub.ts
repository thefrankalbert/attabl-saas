/**
 * Nettoyage des adresses avant envoi a Sentry (audit PR #550, M1).
 *
 * Le jeton d'une invitation voyage dans le fragment `#t=<jeton>` (jamais envoye
 * a un serveur) ou, pour les anciens liens, dans `?token=<jeton>`. Le SDK
 * navigateur de Sentry enregistre pourtant l'adresse de depart dans le fil
 * d'Ariane `navigation` (`from`), puis dans `event.request.url` : le jeton,
 * valable 24 h, partirait chez un tiers. Chaque adresse est donc nettoyee ici,
 * dans `beforeBreadcrumb` ET `beforeSend`.
 *
 * Seule la VALEUR du parametre est remplacee : le reste de l'adresse (chemin,
 * autres parametres) reste lisible pour le diagnostic.
 */

import type { ExhaustiveDataCollection } from '@sentry/nextjs';

// `token_hash`: lien de recuperation du mot de passe (audit securite du
// 2026-12-13, M-1), au cas ou une adresse le porterait encore en clair.
// `k`: cle du QR d'une table. Les formes encodees (%3F, %26, %23, %3D) sont
// celles d'une adresse rangee dans le parametre d'une autre (?redirect=...).
const TOKEN_PARAM =
  /(^|[#?&;]|%3F|%26|%23)(t|k|token|token_hash|access_token|refresh_token|code)(=|%3D)(?:(?!%26|%23)[^&#;\s"])*/gi;

export const SCRUBBED = '[Filtered]';

export function scrubTokenFromUrl(url: string): string {
  return url.replace(TOKEN_PARAM, `$1$2$3${SCRUBBED}`);
}

/**
 * Jamais nettoyees: ce sont des lignes de code source, ou `;t=` est du
 * JavaScript minifie et non un jeton.
 */
const SOURCE_CODE_KEYS = new Set(['pre_context', 'context_line', 'post_context']);

/**
 * Nettoie toute valeur texte, dans les listes et les objets imbriques, quel que
 * soit le champ. Viser des champs precis a deja laisse fuir un jeton: Sentry v11
 * range les en-tetes en liste (`http.request.header.referer: ['...?token=...']`).
 */
function scrubDeep(value: unknown, seen: Map<object, unknown>): unknown {
  if (typeof value === 'string') return scrubTokenFromUrl(value);
  if (value === null || typeof value !== 'object') return value;
  const known = seen.get(value);
  if (known) return known;
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    seen.set(value, list);
    for (const item of value) list.push(scrubDeep(item, seen));
    return list;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const [key, item] of Object.entries(value)) {
    copy[key] = SOURCE_CODE_KEYS.has(key) ? item : scrubDeep(item, seen);
  }
  return copy;
}

export function scrubBreadcrumb<T extends object>(breadcrumb: T): T {
  return scrubDeep(breadcrumb, new Map()) as T;
}

interface WithData {
  data?: Record<string, unknown>;
  description?: string;
}

interface ScrubbableEvent {
  request?: {
    url?: string;
    headers?: Record<string, string>;
    query_string?: unknown;
    data?: unknown;
    cookies?: unknown;
  };
  breadcrumbs?: WithData[];
  spans?: WithData[];
  transaction?: string;
  contexts?: { trace?: WithData } & Record<string, unknown>;
  sdkProcessingMetadata?: Record<string, unknown>;
}

/** Tout l'evenement: erreur, transaction, spans, fils d'Ariane, contextes. */
export function scrubEventUrls<T extends ScrubbableEvent>(event: T): T {
  const { sdkProcessingMetadata: meta, ...sent } = event;
  const next = scrubDeep(sent, new Map()) as T;
  // Objets vivants du SDK (requete, portees), non envoyes: gardes tels quels,
  // sauf le contexte recopie dans l'en-tete de l'envoi (nom de transaction).
  if (meta) {
    const dynamicSamplingContext = scrubDeep(meta.dynamicSamplingContext, new Map());
    next.sdkProcessingMetadata = { ...meta, dynamicSamplingContext };
  }
  return next;
}

/** En-tetes conserves (liste blanche); tout le reste est retire. */
const SAFE_HEADERS = new Set([
  'user-agent',
  'accept',
  'accept-language',
  'content-type',
  'content-length',
  'host',
  'referer',
]);

/**
 * Collecte de donnees de Sentry (23/12/2026). En v11, `sendDefaultPii` est
 * remplace par `dataCollection`, et son absence collecte PAR DEFAUT l'identite
 * et l'adresse IP, les cookies, les corps des requetes entrantes et sortantes
 * (appels a la base compris), les requetes SQL et les files. La v10 ne
 * collectait rien de cela. On revient donc explicitement au comportement v10,
 * en plus strict : en-tetes limites a la liste blanche ci-dessus, aucun
 * parametre d'adresse. Passe aux trois `Sentry.init` (serveur, edge, navigateur).
 * `satisfies ExhaustiveDataCollection` : toute cle ajoutee par une future
 * version du SDK casse le typecheck au lieu d'etre collectee en silence.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: [...SAFE_HEADERS] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

/**
 * Evenements serveur et edge (erreurs ET transactions) : adresses nettoyees,
 * puis corps, cookies, en-tetes cookie/authorization et query string retires
 * (defense en profondeur, en plus de SENTRY_DATA_COLLECTION).
 */
export function scrubServerEvent<T extends ScrubbableEvent>(event: T): T {
  const next = scrubEventUrls(event);
  if (next.request) {
    const request = { ...next.request };
    if (request.data) request.data = SCRUBBED;
    if (request.cookies) request.cookies = {};
    if (request.query_string) request.query_string = SCRUBBED;
    if (request.headers) {
      const headers = { ...request.headers };
      for (const name of Object.keys(headers)) {
        if (!SAFE_HEADERS.has(name.toLowerCase())) delete headers[name];
      }
      request.headers = headers;
    }
    next.request = request;
  }
  return next;
}

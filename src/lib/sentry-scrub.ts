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
const TOKEN_PARAM = /(^|[#?&;])(t|token|token_hash|code)=[^&#;]*/gi;

export const SCRUBBED = '[Filtered]';

export function scrubTokenFromUrl(url: string): string {
  return url.replace(TOKEN_PARAM, `$1$2=${SCRUBBED}`);
}

/** Toute valeur texte: les cles d'adresse varient (url.query, http.fragment...). */
function scrubData<T extends Record<string, unknown>>(data: T): T {
  const copy: Record<string, unknown> = { ...data };
  for (const [key, value] of Object.entries(copy)) {
    if (typeof value === 'string') copy[key] = scrubTokenFromUrl(value);
  }
  return copy as T;
}

interface WithData {
  data?: Record<string, unknown>;
  description?: string;
}

export function scrubBreadcrumb<T extends WithData>(breadcrumb: T): T {
  if (!breadcrumb.data) return breadcrumb;
  return { ...breadcrumb, data: scrubData(breadcrumb.data) };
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
}

/** Adresse de la requete, Referer, fils d'Ariane et spans de l'evenement. */
export function scrubEventUrls<T extends ScrubbableEvent>(event: T): T {
  const next: T = { ...event };
  if (event.request) {
    const request = { ...event.request };
    if (typeof request.url === 'string') request.url = scrubTokenFromUrl(request.url);
    if (request.headers) {
      const headers = { ...request.headers };
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'referer') headers[name] = scrubTokenFromUrl(headers[name]);
      }
      request.headers = headers;
    }
    next.request = request;
  }
  if (event.breadcrumbs) next.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  if (event.spans) next.spans = event.spans.map(scrubBreadcrumb);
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
 * Nom de transaction et description des spans nettoyes aussi.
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
  if (next.contexts?.trace?.data) {
    next.contexts = {
      ...next.contexts,
      trace: { ...next.contexts.trace, data: scrubData(next.contexts.trace.data) },
    };
  }
  if (typeof next.transaction === 'string') next.transaction = scrubTokenFromUrl(next.transaction);
  if (next.spans) {
    next.spans = next.spans.map((span) =>
      typeof span.description === 'string'
        ? { ...span, description: scrubTokenFromUrl(span.description) }
        : span,
    );
  }
  return next;
}

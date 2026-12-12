'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/** Hotes mesures : le site d'ATTABL, jamais les sous-domaines des restaurants. */
const HOTES = new Set(['attabl.com', 'www.attabl.com']);
const PRIVE = /^\/(admin|sites|auth)(\/|$)/;

/**
 * Ne laisse sortir que l'adresse de la page : les parametres portent des jetons
 * (code d'acces testeurs, liens de connexion). Seuls les utm_* sont gardes.
 */
export function nettoyerVisite(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);
  if (!HOTES.has(url.hostname) || PRIVE.test(url.pathname)) return null;
  const utm = [...url.searchParams].filter(([cle]) => cle.startsWith('utm_'));
  url.search = new URLSearchParams(utm).toString();
  url.hash = '';
  return { ...event, url: url.toString() };
}

/** Mesure d'audience Vercel : sans cookie, inactive hors production Vercel. */
export function Audience(): React.ReactElement {
  return <Analytics beforeSend={nettoyerVisite} />;
}

// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from '@sentry/nextjs';

import { SENTRY_DATA_COLLECTION, scrubServerEvent } from '@/lib/sentry-scrub';

const dsn = (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN)?.trim();

Sentry.init({
  dsn,
  // Previews (19/12/2026): rien n'est envoye. Le quota mensuel d'erreurs est
  // partage avec la production, et la CSP des previews bloque deja leur
  // tunnel /monitoring cote navigateur. Les journaux Vercel gardent tout.
  enabled: !!dsn && process.env.VERCEL_ENV !== 'preview',
  // production / preview on Vercel, local otherwise: errors from a laptop no
  // longer land in the production view.
  environment: process.env.VERCEL_ENV || 'local',

  // Performance Monitoring
  // Capture 10% of transactions in production
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

  // Sentry v11 collecte par defaut identite, cookies, corps et requetes SQL:
  // on garde le comportement restrictif de la v10 (voir sentry-scrub.ts).
  dataCollection: SENTRY_DATA_COLLECTION,
  // v11 envoie les spans en flux par defaut et ignore alors
  // beforeSendTransaction : le nettoyage des jetons d'adresse ne tournait plus.
  // 'static' garde les transactions et leur filtre, comme en v10.
  traceLifecycle: 'static',
  // v11 attache par defaut une pile synthetique a captureMessage : tous les
  // messages du logger etaient regroupes sous le titre "sendToSentry".
  attachStacktrace: false,

  // SENTRY_DEBUG=1 (set on Vercel previews only) prints what @sentry/core and
  // @sentry/node do in the runtime logs (the messages of @sentry/nextjs are
  // removed at build time, see `excludeDebugStatements` in next.config.mjs).
  debug: process.env.SENTRY_DEBUG === '1',

  // Strip sensitive data and token URLs (token_hash, code) from events and
  // transactions before sending to Sentry
  beforeSend: scrubServerEvent,
  beforeSendTransaction: scrubServerEvent,
});

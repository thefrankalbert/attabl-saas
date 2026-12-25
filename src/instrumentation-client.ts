// Sentry in the browser.
//
// This file MUST be named instrumentation-client.ts. It used to be
// sentry.client.config.ts, which only the Webpack plugin injects: this project
// builds with Turbopack, so that file was never loaded and Sentry never ran in
// the browser in production (no DSN in the client bundle, measured 2026-11-20).
// https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client

import * as Sentry from '@sentry/nextjs';

import { SENTRY_DATA_COLLECTION, scrubBreadcrumb, scrubEventUrls } from '@/lib/sentry-scrub';

// zod essaie `new Function` au premier schema pour savoir s'il peut compiler. Notre
// CSP le refuse, a raison, et chaque essai partait en alerte (SAAS-42). Reglage lu
// par zod lui-meme ; l'importer pour appeler config() pese 5 Ko de plus par page.
(globalThis as { __zod_globalConfig?: object }).__zod_globalConfig = { jitless: true };

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

Sentry.init({
  dsn,
  // Previews (19/12/2026): rien n'est envoye. Le quota mensuel d'erreurs est
  // partage avec la production, et la CSP des previews bloque deja leur
  // tunnel /monitoring cote navigateur. Les journaux Vercel gardent tout.
  enabled: !!dsn && process.env.NEXT_PUBLIC_VERCEL_ENV !== 'preview',
  // production / preview on Vercel, local otherwise: errors from a laptop no
  // longer land in the production view.
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV || 'local',

  // No performance tracing in the browser (2026-12-25): 24 KB on every page. Its
  // code is removed at build time, see `bundleSizeOptimizations` in next.config.mjs.

  // Sentry v11 collecte par defaut identite, cookies, corps et requetes SQL:
  // on garde le comportement restrictif de la v10 (voir sentry-scrub.ts).
  dataCollection: SENTRY_DATA_COLLECTION,
  // Meme reglage que le serveur (voir sentry.server.config.ts).
  traceLifecycle: 'static',
  // v11 attache par defaut une pile synthetique a captureMessage : tous les
  // messages du logger etaient regroupes sous le titre "sendToSentry".
  attachStacktrace: false,

  // No Session Replay, on purpose (2026-11-20): it added 91 KB (275 KB unpacked)
  // of JavaScript to EVERY page, the heaviest file on a phone over 3G, and it
  // records what customers see on screen (names, phone numbers), a processing
  // of personal data that would have to be declared. Errors are still reported.

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,

  // Filter out non-essential breadcrumbs
  beforeBreadcrumb(breadcrumb) {
    if (breadcrumb.category === 'console') {
      if (breadcrumb.level !== 'warning' && breadcrumb.level !== 'error') {
        return null;
      }
    }
    // Le jeton d'invitation (#t=..., ?token=...) ne doit jamais quitter le
    // navigateur, meme dans l'adresse d'une navigation (audit PR #550, M1).
    return scrubBreadcrumb(breadcrumb);
  },

  // Strip sensitive data from client events
  beforeSend(event) {
    if (event.request?.data) {
      event.request.data = '[Filtered]';
    }
    // La page de l'erreur : le SDK la tirait des mesures de vitesse, retirees.
    event.transaction ??= globalThis.location?.pathname;
    return scrubEventUrls(event);
  },
});

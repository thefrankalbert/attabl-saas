/**
 * Previews (19/12/2026): aucune erreur n'est envoyee a Sentry depuis une
 * preview. Le quota mensuel est partage avec la production; la panne du 17/12
 * l'a deja vide.
 */
import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

const init = vi.fn();
vi.mock('@sentry/nextjs', () => ({
  init: (...args: unknown[]) => init(...args),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  init.mockClear();
});

const CONFIGS = [
  { fichier: '../../sentry.server.config', env: 'VERCEL_ENV', dsn: 'SENTRY_DSN' },
  { fichier: '../../sentry.edge.config', env: 'VERCEL_ENV', dsn: 'SENTRY_DSN' },
  {
    fichier: '../instrumentation-client',
    env: 'NEXT_PUBLIC_VERCEL_ENV',
    dsn: 'NEXT_PUBLIC_SENTRY_DSN',
  },
] as const;

describe.each(CONFIGS)('$fichier', ({ fichier, env, dsn }) => {
  it('preview: Sentry desactive', async () => {
    vi.stubEnv(dsn, 'https://cle@exemple.ingest.sentry.io/1');
    vi.stubEnv(env, 'preview');
    await import(fichier);
    expect(init.mock.calls[0][0]).toMatchObject({ enabled: false });
  });

  it('temoin: production, Sentry actif', async () => {
    vi.stubEnv(dsn, 'https://cle@exemple.ingest.sentry.io/1');
    vi.stubEnv(env, 'production');
    await import(fichier);
    expect(init.mock.calls[0][0]).toMatchObject({ enabled: true });
  });
});

it('navigateur: aucune mesure de vitesse, et zod sans eval (SAAS-42)', async () => {
  await import('../instrumentation-client');
  expect(init.mock.calls[0][0]).not.toHaveProperty('tracesSampleRate');
  const { config } = await import('zod');
  expect(config().jitless).toBe(true);
});

it('navigateur: une erreur garde le nom de sa page', async () => {
  vi.stubGlobal('location', { pathname: '/login' });
  await import('../instrumentation-client');
  const { beforeSend } = init.mock.calls[0][0];
  expect(beforeSend({})).toMatchObject({ transaction: '/login' });
  expect(beforeSend({ transaction: '/autre' })).toMatchObject({ transaction: '/autre' });
});

it('excludeTracing garde les mesures du serveur: core et node restent externes', () => {
  const source = readFileSync('next.config.mjs', 'utf8');
  const externes = source.match(/serverExternalPackages: \[([^\]]*)\]/)?.[1];
  expect(source).toContain('excludeTracing: true');
  expect(externes).toContain("'@sentry/core'");
  expect(externes).toContain("'@sentry/node'");
});

/**
 * Sentry v11 (23/12/2026): sans `dataCollection`, le SDK collecte par defaut
 * identite et IP, cookies, corps des requetes et requetes SQL. Chaque
 * configuration doit poser le reglage restrictif.
 */
describe.each(CONFIGS)('$fichier: collecte restreinte', ({ fichier, env, dsn }) => {
  it('aucune donnee personnelle collectee par defaut', async () => {
    vi.stubEnv(dsn, 'https://cle@exemple.ingest.sentry.io/1');
    vi.stubEnv(env, 'production');
    await import(fichier);
    const collecte = init.mock.calls[0][0].dataCollection;
    expect(collecte).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      genAI: { inputs: false, outputs: false },
      httpHeaders: { response: false },
      graphQL: { document: false, variables: false },
      mcp: { inputs: false, outputs: false },
    });
    // Sans 'static', v11 ignore beforeSendTransaction (nettoyage des jetons).
    expect(init.mock.calls[0][0].traceLifecycle).toBe('static');
    // Sans false, v11 regroupe tous les messages du logger sous "sendToSentry".
    expect(init.mock.calls[0][0].attachStacktrace).toBe(false);
    const enTetes: string[] = collecte.httpHeaders.request.allow;
    expect(enTetes).not.toContain('cookie');
    expect(enTetes).not.toContain('authorization');
  });
});

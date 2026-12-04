/**
 * Audit securite 2026-12-04, S1: quelles adresses echappent au proxy.
 *
 * Le filtre est compile avec la fonction de Next elle-meme
 * (`getMiddlewareMatchers`), pas avec une imitation: un test qui recompilerait
 * le motif a sa facon pourrait passer alors que Next le lit autrement.
 *
 * Temoin negatif: l'ANCIEN motif est compile de la meme facon et DOIT laisser
 * passer les adresses dangereuses. Sans ce temoin, un compilateur qui
 * rendrait toujours "le proxy s'execute" ferait passer ce test pour rien.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { config } from '../proxy';

// Fonction interne de Next (celle du build), presente a l'execution mais pas
// dans ses declarations de types: chargee par require, avec sa forme ecrite ici.
type CompiledMatcher = { regexp: string };
const { getMiddlewareMatchers } = createRequire(import.meta.url)(
  'next/dist/build/analysis/get-page-static-info',
) as { getMiddlewareMatchers: (matchers: string[], nextConfig: object) => CompiledMatcher[] };

const ANCIEN_MOTIF =
  '/((?!_next/static|_next/image|favicon.ico|sw.js|sounds/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|wav|mp3|ogg|pdf|xlsx|xls|csv|woff|woff2|ttf|eot)$).*)';

function compiler(motif: string): RegExp {
  const [matcher] = getMiddlewareMatchers([motif], {});
  // nosemgrep: detect-non-literal-regexp -- test seul, le motif est la sortie de Next pour une constante de proxy.ts, aucune entree utilisateur
  return new RegExp(matcher.regexp);
}

const proxyMatcher = compiler(config.matcher[0]);

/** Adresses qui peuvent atteindre du code de route: le proxy DOIT s'executer. */
const ADRESSES_DE_ROUTE = [
  '/',
  '/introuvable.png',
  '/sites/demo/admin/orders/x.png',
  '/sites/demo/admin/menus/x.pdf',
  '/sites/demo/admin/inventory/counts/x.csv',
  '/sites/demo/orders/x.xlsx',
  '/admin/orders/x.svg',
  '/auth/callback',
  '/auth/x.png',
  '/marketing/../sites/demo/admin/x.png',
  '/marketing/x.html',
  '/api/orders',
  '/robots.txt',
  '/sitemap.xml',
  '/sites/demo/x.json',
  '/sites/demo/admin/x.jpg',
  '/marketing/../sites/demo/admin/x.json',
];

describe('S1: filtre du proxy', () => {
  it.each(ADRESSES_DE_ROUTE)('le proxy s execute pour %s', (adresse) => {
    expect(proxyMatcher.test(adresse)).toBe(true);
  });

  it('temoin negatif: l ancien motif sautait le proxy sur une route dynamique', () => {
    const ancien = compiler(ANCIEN_MOTIF);
    expect(ancien.test('/sites/demo/admin/orders/x.png')).toBe(false);
    expect(ancien.test('/introuvable.png')).toBe(false);
  });

  it('chaque fichier reel de public/ est servi sans proxy', () => {
    const racine = path.resolve(__dirname, '../../public');
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const entree of fs.readdirSync(dossier, { withFileTypes: true })) {
        const chemin = path.join(dossier, entree.name);
        if (entree.isDirectory()) parcourir(chemin);
        else fichiers.push(`/${path.relative(racine, chemin).split(path.sep).join('/')}`);
      }
    };
    parcourir(racine);
    expect(fichiers.length).toBeGreaterThan(50);
    const traverses = fichiers.filter((f) => proxyMatcher.test(f));
    expect(traverses).toEqual([]);
  });

  it.each([
    '/_next/static/chunks/main.js',
    '/_next/image',
    '/favicon.ico',
    '/sw.js',
    '/swe-worker-5c72df51.js',
    '/workbox-4d2b7a1e.js',
    '/sw.js.map',
  ])('les ressources du build %s restent hors proxy', (adresse) => {
    expect(proxyMatcher.test(adresse)).toBe(false);
  });

  // S1 faible: liste d'extensions elargie aux types statiques probables, dans
  // les seuls dossiers statiques (aucune route n'y existe).
  it.each([
    '/marketing/photo.jpg',
    '/marketing/photo.jpeg',
    '/marketing/anim.gif',
    '/marketing/photo.avif',
    '/icons/x.ico',
    '/marketing/clip.webm',
    '/sounds/bip.mp3',
    '/sounds/bip.ogg',
    '/fonts/x.woff',
    '/fonts/x.ttf',
    '/marketing/notes.txt',
    '/marketing/flux.xml',
    '/icons/donnees.json',
  ])('fichier statique %s hors proxy', (adresse) => {
    expect(proxyMatcher.test(adresse)).toBe(false);
  });
});

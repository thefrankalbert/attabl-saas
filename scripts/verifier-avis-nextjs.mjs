#!/usr/bin/env node
/**
 * Refuse une version de Next.js touchee par un avis de securite haut ou critique.
 *
 * Pourquoi: `pnpm audit` lit la base npm, alimentee par la base mondiale GitHub.
 * Le 2026-12-24, les 8 avis publies le 15/12 par vercel/next.js n'y etaient pas
 * encore: l'audit restait vert sur une version touchee. On lit donc aussi les
 * avis a leur source, le depot de Next.js.
 *
 * On ne retient que les avis ABSENTS de la base mondiale. Les autres sont deja
 * couverts par `pnpm audit`, avec des plages relues par GitHub; celles du depot
 * sont saisies a la main et parfois fausses (">=13.5.1" sans borne haute, "=>"),
 * ce qui ferait refuser a tort une version corrigee.
 *
 * Panne de l'API: on avertit sans bloquer (sinon une panne de GitHub fermerait
 * toutes les PR). Exception assumee: la meme liste que pnpm audit,
 * `auditConfig.ignoreGhsas` dans pnpm-workspace.yaml.
 *
 * Sortie: ^avis-nextjs: OK|TOUCHE|INDISPONIBLE
 * Test: scripts/__tests__/verifier-avis-nextjs.test.sh
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const URL_AVIS =
  'https://api.github.com/repos/vercel/next.js/security-advisories?state=published&per_page=100';

const require = createRequire(import.meta.url);
// semver est embarque dans next, deja installe: aucune dependance a ajouter.
const semver = require('next/dist/compiled/semver');

const version =
  process.env.VERSION_NEXT ||
  JSON.parse(readFileSync('node_modules/next/package.json', 'utf8')).version;
if (!semver.valid(version)) throw new Error(`Version de Next.js illisible: ${version}`);

async function lireJson(url) {
  const reponse = await fetch(url, {
    headers: {
      accept: 'application/vnd.github+json',
      ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
  return {
    corps: await reponse.json(),
    suivante: reponse.headers.get('link')?.match(/<([^>]+)>; rel="next"/)?.[1],
  };
}

/**
 * Seul un avis "reviewed" alimente npm, donc `pnpm audit`; la liste renvoie
 * aussi les autres. On passe par la liste filtree et non par /advisories/{id}: pour
 * un avis absent, cette derniere repond 404 a une personne mais 403 au jeton
 * d'un workflow, et le controle n'aurait jamais bloque en CI (mesure sur #754).
 */
async function estDansLaBaseMondiale(id) {
  const { corps } = await lireJson(`https://api.github.com/advisories?ghsa_id=${id}`);
  if (!Array.isArray(corps)) throw new Error('reponse illisible');
  return corps.some((a) => a.ghsa_id === id && a.type === 'reviewed');
}

const ignores = new Set(
  [...readFileSync('pnpm-workspace.yaml', 'utf8').matchAll(/^\s+- (GHSA-[\w-]+)/gm)].map(
    (m) => m[1],
  ),
);

/**
 * Next.js ecrit la virgule dans deux sens: ">= 16.0.0, <= 16.5.1" (et),
 * ">=13.0.0 <15.5.15, >=16.0 <16.2.3" (ou). Elle ne veut dire "et" qu'entre une
 * borne basse seule et une borne haute; partout ailleurs, "ou". Une plage
 * illisible compte comme touchee: mieux vaut une fausse alerte qu'un avis passe
 * sous silence.
 */
function estTouchee(plage) {
  const norme = semver.validRange(
    (plage ?? '').replace(/(>=?\s*[^\s,<>|]+)\s*,\s*(?=<)/g, '$1 ').replaceAll(',', ' || '),
  );
  return !plage || norme === null || semver.satisfies(version, norme, { includePrerelease: true });
}

/** Gravite ou paquet non renseignes: on retient l'avis plutot que de l'ignorer. */
function nousConcerne(a) {
  if (['low', 'medium'].includes(a.severity) || ignores.has(a.ghsa_id)) return false;
  const plages = a.vulnerabilities ?? [];
  return (
    plages.length === 0 ||
    plages.some(
      (v) =>
        ['next', 'next.js'].includes(v.package?.name ?? 'next') &&
        estTouchee(v.vulnerable_version_range),
    )
  );
}

// Une panne ne doit jamais effacer un avis deja confirme: on la note, on continue.
let panne = '';
let lus = 0;
const touches = [];
let url = URL_AVIS;
while (url) {
  try {
    const { corps, suivante } = await lireJson(url);
    // Une liste vide n'est pas une bonne nouvelle: Next.js a des dizaines d'avis.
    if (!Array.isArray(corps) || corps.length === 0) throw new Error('liste vide ou illisible');
    lus += corps.length;
    url = suivante;
    for (const a of corps) {
      try {
        if (nousConcerne(a) && !(await estDansLaBaseMondiale(a.ghsa_id))) touches.push(a);
      } catch (erreur) {
        panne = `${a?.ghsa_id}: ${erreur.message}`;
      }
    }
  } catch (erreur) {
    panne = erreur.message;
    break;
  }
}

// Une seule ligne par message: un saut de ligne venu d'un avis pourrait
// ecrire une commande de workflow.
const uneLigne = (texte) => String(texte).replace(/\s+/g, ' ');
for (const a of touches) {
  console.log(
    uneLigne(`::error::${a.ghsa_id} (${a.severity}) touche next ${version}: ${a.summary}`),
  );
}
if (panne) {
  console.log(uneLigne(`::warning::Avis de securite Next.js lus en partie seulement (${panne}).`));
}
const verdict = touches.length ? 'TOUCHE' : panne ? 'INDISPONIBLE' : 'OK';
console.log(`avis-nextjs: ${verdict} (next ${version}, ${lus} avis lus)`);
process.exit(touches.length ? 1 : 0);

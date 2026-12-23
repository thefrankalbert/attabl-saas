// Apres `pnpm build`: lit un vrai PDF avec les SEULS fichiers que Next envoie avec
// la route d'import. Les tests unitaires ne voient pas cette panne: le 2026-12-23,
// tout etait vert alors que l'application construite refusait tous les PDF.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsPDF } from 'jspdf';

const LIMITE_VERCEL_MO = 250;
const racine = process.cwd();
const trace = path.join(racine, '.next/server/app/api/menu-import-pdf/route.js.nft.json');
const fichiers = JSON.parse(fs.readFileSync(trace, 'utf8')).files;
const copie = fs.mkdtempSync(path.join(os.tmpdir(), 'lecteur-pdf-'));

try {
  let octets = 0;
  let natif = null;
  for (const fichier of fichiers) {
    const source = path.resolve(path.dirname(trace), fichier);
    const cible = path.join(copie, path.relative(racine, source));
    const info = fs.lstatSync(source, { throwIfNoEntry: false });
    if (!info || fs.lstatSync(cible, { throwIfNoEntry: false })) continue;
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    if (info.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(source), cible);
    } else if (info.isFile()) {
      fs.copyFileSync(source, cible);
      octets += info.size;
      if (/skia\..*\.node$/.test(source)) natif = path.basename(source);
    }
  }

  const carte = new jsPDF();
  carte.text('Poulet braise 4500 FCFA', 10, 20);
  fs.writeFileSync(path.join(copie, 'carte.pdf'), Buffer.from(carte.output('arraybuffer')));

  // Next relie chaque paquet externe a `.next/node_modules/<nom>-<empreinte>`.
  const liens = path.join(copie, '.next/node_modules');
  const paquet = fs.readdirSync(liens).find((nom) => nom.startsWith('pdf-parse-'));
  if (!paquet) throw new Error('pdf-parse est empaquete (voir serverExternalPackages)');
  // Memes appels que src/services/pdf-import.service.ts.
  fs.writeFileSync(
    path.join(copie, '.next/lire.mjs'),
    `import fs from 'node:fs';
const { getData } = await import('${paquet}/worker');
const { PDFParse } = await import('${paquet}');
PDFParse.setWorker(getData());
const lecteur = new PDFParse({ data: new Uint8Array(fs.readFileSync(process.argv[2])) });
process.stdout.write((await lecteur.getText({ pageJoiner: '' })).text);
await lecteur.destroy();`,
  );
  const texte = execFileSync(
    process.execPath,
    [path.join(copie, '.next/lire.mjs'), path.join(copie, 'carte.pdf')],
    { encoding: 'utf8' },
  );
  if (!texte.includes('Poulet braise 4500 FCFA')) throw new Error(`texte lu: "${texte}"`);
  const mo = Math.round(octets / 1024 / 1024);
  if (mo >= LIMITE_VERCEL_MO) throw new Error(`fonction de ${mo} Mo, limite ${LIMITE_VERCEL_MO}`);
  process.stdout.write(`lecteur-pdf: OK (${mo} Mo, ${natif})\n`);
} catch (erreur) {
  process.stderr.write(`lecteur-pdf: FAIL ${erreur.message}\n`);
  process.exitCode = 1;
} finally {
  fs.rmSync(copie, { recursive: true, force: true });
}

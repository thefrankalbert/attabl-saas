/**
 * Captures du produit montrees sur la page d'accueil, prises sur un banc LOCAL
 * (restaurant de demonstration "lepicurien", voir scripts/seed-demo.ts).
 *
 * Usage : NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
 *         CAPTURE_PASSWORD=... node scripts/captures-accueil.mjs <dossier>
 * Le serveur (pnpm build puis next start) doit tourner sur CAPTURE_PORT (3293).
 * Ecrit des PNG dans <dossier>. Ecrans de la section "Le vrai produit" :
 *   cwebp -q 82 <nom>.png -o public/marketing/home/captures/<nom publie>.webp
 * Nom publie : champ "file" de HomeScreens.tsx. Le changer quand l image change
 * (l optimiseur garde en cache une image par adresse).
 * Les fichiers ecran-*.png sont incrustes dans les photos par
 * scripts/incruster-ecrans.sh.
 */
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { chromium } from '@playwright/test';

const out = process.argv[2];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const password = process.env.CAPTURE_PASSWORD;
if (!out || !url || !anon || !password) throw new Error('dossier ou variables manquants');
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
  throw new Error('Captures sur une base locale uniquement');
}

const sb = createClient(url, anon, { auth: { persistSession: false } });
const { data, error } = await sb.auth.signInWithPassword({
  email: 'owner@demo.attabl.com',
  password,
});
if (error) throw error;
const cookies = [];
const ssr = createServerClient(url, anon, {
  cookies: { getAll: () => [], setAll: (c) => cookies.push(...c) },
});
await ssr.auth.setSession(data.session);

const base = `http://lepicurien.localhost:${process.env.CAPTURE_PORT ?? 3293}`;

// Passe la liste "Pour bien demarrer" : les chiffres du jour en haut de l'ecran.
async function showFigures(page) {
  await page.getByText('7j', { exact: true }).first().press('Enter');
  // Le graphique ouvre d'office l'infobulle du dernier jour complet : masquee ici.
  await page.addStyleTag({ content: '.recharts-tooltip-wrapper { display: none !important }' });
  await page.evaluate(() => {
    const main = document.querySelector('#main-content');
    const label = [...main.querySelectorAll('*')].find(
      (el) => !el.children.length && el.textContent.trim() === 'Commandes du jour',
    );
    let card = label;
    while (card && card.getBoundingClientRect().height < 150) card = card.parentElement;
    main.scrollTop += card.getBoundingClientRect().top - main.getBoundingClientRect().top - 16;
  });
}

async function openPlan(page) {
  await page.getByRole('button', { name: /^Salle\s*\d+\/\d+$/ }).click();
  await page.getByRole('button', { name: 'Plan 2D', exact: true }).click();
}

async function openKitchen(page) {
  // Active le son : le bandeau "Son coupe" disparait.
  await page.getByRole('button', { name: /Son coup/ }).click();
}

async function openPos(page) {
  for (const dish of ['Salade Cesar', 'Magret de canard roti', 'Pancakes au sirop']) {
    await page.getByText(dish, { exact: true }).first().click();
    await page.waitForTimeout(400);
  }
}

// nom, chemin, largeur, hauteur, echelle, geste avant la capture
const SHOTS = [
  ['tableau-de-bord', '/admin', 1536, 960, 25 / 24, showFigures],
  ['salle', '/admin/service', 1440, 900, 10 / 9, openPlan],
  ['caisse', '/admin/pos', 1280, 800, 1.25, openPos],
  ['cuisine', '/admin/kitchen', 1280, 800, 1.25, openKitchen],
  ['rapport', '/admin/reports', 1280, 800, 1.25],
  ['ecran-bureau', '/admin', 1280, 960, 1.5, showFigures],
  ['ecran-comptoir', '/admin/pos', 1180, 915, 1.5, openPos],
];

const browser = await chromium.launch();
for (const [name, path, width, height, deviceScaleFactor, gesture] of SHOTS) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor,
    colorScheme: 'light',
    locale: 'fr-FR',
    serviceWorkers: 'block',
    bypassCSP: true,
  });
  await context.addCookies(cookies.map(({ name, value }) => ({ name, value, url: base })));
  await context.addInitScript(() => localStorage.setItem('theme', 'light'));
  await context.route('**/_next/image?*', async (route) => {
    const source = new URL(route.request().url()).searchParams.get('url');
    if (!source?.startsWith(url)) return route.continue();
    return route.fulfill({ response: await route.fetch({ url: source }) });
  });
  context.setDefaultTimeout(120000);
  const page = await context.newPage();
  await page.goto(base + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);
  await gesture?.(page);
  await page.mouse.move(0, 0, { steps: 5 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/${name}.png` });
  await context.close();
}
await browser.close();

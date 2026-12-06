/**
 * Parcours 10: tout le SaaS tient a toutes les largeurs, en clair et en sombre,
 * et rien ne saute quand on choisit une option.
 *
 * Ne le 2026-12-06: sur son telephone, le proprietaire a vu le pied de page du
 * formulaire beta sauter a chaque selection, parce que la carte changeait de
 * hauteur. Le parcours 09 mesurait deja le debordement et les textes coupes,
 * mais sur 11 pages et 5 largeurs, et ne mesurait AUCUN saut de mise en page.
 *
 * Outils eprouves utilises (aucune mesure "fait maison" sur les classes CSS):
 *  - Layout Instability API du navigateur (`PerformanceObserver` sur
 *    `layout-shift`): la mesure qui sert a calculer le CLS des Core Web Vitals.
 *    On garde aussi les decalages qui suivent un clic (`hadRecentInput`), que
 *    le CLS ignore mais que l'utilisateur voit: c'est le saut du pied de page.
 *  - axe-core (Deque) pour la regle WCAG 2.2 `target-size`.
 *  - mesures rendues partagees avec le parcours 09 (`fixtures/visual.ts`).
 *
 * Chaque page est mesuree a 360, 375, 390, 768, 1024, 1280 et 1440 px, en clair
 * et en sombre. Echecs "doux": une largeur en echec ne masque pas les autres.
 * RESP_REPORT=<fichier> ecrit en plus chaque mesure (JSON par ligne) pour
 * l'audit.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { appendFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { hasSeedEnv, journeyEnv } from './fixtures/env';
import { OWNER } from './fixtures/personas';
import {
  getAdmin,
  seedTenantWithMenu,
  seedStaffForTenant,
  seedOrderRow,
  teardownTenantBySlug,
} from './fixtures/seed';
import { mesurerCasse, attendreContenu } from './fixtures/visual';

const SLUG = journeyEnv.tenantSlug;
const ADMIN = `/sites/${SLUG}/admin`;
// RESP_LARGEURS=768,1024 et RESP_THEMES=light restreignent un passage de mise au point.
const LARGEURS_COMPLETES = (process.env.RESP_LARGEURS ?? '360,375,390,768,1024,1280,1440')
  .split(',')
  .map(Number);
const HAUTEURS: Record<number, number> = {
  360: 740,
  375: 812,
  390: 844,
  768: 1024,
  1024: 768,
  1280: 800,
  1440: 900,
};
type Theme = 'light' | 'dark';
const THEMES = (process.env.RESP_THEMES ?? 'light,dark').split(',') as Theme[];

/** Pages publiques (vitrine, connexion, pages autonomes). */
const PAGES_PUBLIQUES = [
  '/',
  '/features',
  '/pricing',
  '/solutions',
  '/materiel',
  '/about',
  '/contact',
  '/blog',
  '/blog/menu-qr-code-restaurant',
  '/nouveautes',
  '/recherche',
  '/legal',
  '/privacy',
  '/support',
  '/login',
  '/signup',
  '/forgot-password',
  '/checkout/cancel',
  '/unauthorized',
  '/offline',
];

/** Menu client du restaurant de test. */
const PAGES_CLIENT = [`/sites/${SLUG}`, `/sites/${SLUG}/menu`, `/sites/${SLUG}/cart`];

/** Tableau de bord, caisse et cuisine (proprietaire connecte). */
const PAGES_ADMIN = [
  '',
  '/orders',
  '/service',
  '/pos',
  '/kitchen',
  '/cash-register',
  '/items',
  '/categories',
  '/menus',
  '/qr-codes',
  '/coupons',
  '/announcements',
  '/ads',
  '/suggestions',
  '/inventory',
  '/inventory/counts',
  '/inventory/reports',
  '/recipes',
  '/suppliers',
  '/stock-history',
  '/stock-losses',
  '/reports',
  '/reports/advanced',
  '/invoices',
  '/my-sales',
  '/orders/house-accounts',
  '/users',
  '/settings',
  '/settings/tables',
  '/settings/espaces',
  '/settings/permissions',
  '/subscription',
  '/support',
  '/audit-logs',
].map((c) => `${ADMIN}${c}`);

let session: { cookies: Array<Record<string, unknown>>; origins: [] } | undefined;

interface Mesure {
  chemin: string;
  largeur: number;
  theme: Theme;
  debordementX: number;
  libellesCoupes: string[];
  doubleDefilement: string[];
  ciblesPetites: string[];
  sautsChargement: number;
  /** Elements deplaces par les sauts au chargement (Layout Instability API). */
  sourcesSauts: string[];
  sautsInteraction: string[];
}

function rapporter(m: Mesure): void {
  const f = process.env.RESP_REPORT;
  if (f) appendFileSync(f, JSON.stringify(m) + '\n');
}

/**
 * Session du proprietaire posee en cookies, sans passer par /api/login (qui
 * exige Turnstile et une limite de debit Redis, absents d'un build de
 * production local). Les cookies sont produits par @supabase/ssr lui-meme:
 * meme nom, meme decoupage, meme encodage que ceux de l'application.
 */
async function sessionProprietaire(): Promise<NonNullable<typeof session>> {
  const url = journeyEnv.supabaseUrl;
  const anon = journeyEnv.supabaseAnonKey;
  const sb = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({
    email: OWNER.email ?? '',
    password: OWNER.password ?? '',
  });
  if (error || !data.session) throw new Error(`connexion proprietaire: ${error?.message}`);
  const poses: Array<{ name: string; value: string }> = [];
  const ssr = createServerClient(url, anon, {
    cookies: {
      getAll: () => [],
      setAll: (c) => {
        for (const { name, value } of c) poses.push({ name, value });
      },
    },
  });
  await ssr.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  const host = new URL(journeyEnv.baseURL).hostname;
  return {
    cookies: poses.map(({ name, value }) => ({
      name,
      value,
      domain: host,
      path: '/',
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    })),
    origins: [],
  };
}

async function contexte(
  browser: Browser,
  largeur: number,
  theme: Theme,
  connecte: boolean,
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: { width: largeur, height: HAUTEURS[largeur] },
    colorScheme: theme,
    // Mouvement reduit: les animations liees au defilement (titres mot par mot
    // caches tant qu'ils sont sous l'ecran) sont dans leur etat final. On mesure
    // la mise en page, pas une image de l'animation.
    reducedMotion: 'reduce',
    hasTouch: largeur < 1024,
    ...(connecte && session ? { storageState: session as never } : {}),
  });
  if (connecte) {
    // Utilisateur habitue: preferences du shell deja memorisees (cookies lus par
    // le serveur), comme apres sa premiere visite sur cet appareil.
    const domain = new URL(journeyEnv.baseURL).hostname;
    await ctx.addCookies([
      { name: 'attabl-sidebar-collapsed', value: String(largeur < 1024), domain, path: '/' },
      { name: 'attabl-admin-theme', value: theme, domain, path: '/' },
    ]);
  }
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('attabl-admin-theme', t);
      sessionStorage.setItem('attabl_onboarding_dismissed', 'true');
    } catch {
      // stockage indisponible: valeurs par defaut
    }
    // Layout Instability API: tous les decalages, avec ou sans clic recent.
    const w = window as unknown as {
      __sauts: Array<{ v: number; input: boolean; src: string[] }>;
    };
    w.__sauts = [];
    const decrire = (n: Node | null): string => {
      if (!(n instanceof Element)) return n?.nodeName ?? '?';
      const cls = [...n.classList].slice(0, 4).join('.');
      return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${cls ? '.' + cls : ''}`;
    };
    try {
      new PerformanceObserver((liste) => {
        for (const e of liste.getEntries() as Array<
          PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
            sources?: Array<{ node: Node | null; previousRect: DOMRect; currentRect: DOMRect }>;
          }
        >) {
          w.__sauts.push({
            v: e.value,
            input: e.hadRecentInput,
            src: (e.sources ?? []).map(
              (x) =>
                `${decrire(x.node)} y${Math.round(x.previousRect.y)}->${Math.round(x.currentRect.y)} x${Math.round(x.previousRect.x)}->${Math.round(x.currentRect.x)} @${Math.round(e.startTime)}ms`,
            ),
          });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // navigateur sans l'API: aucune mesure de saut
    }
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent =
        'nextjs-portal, [data-agentation-portal], [data-feedback-toolbar] { display: none !important; }';
      document.head.appendChild(s);
    });
  }, theme);
  return ctx;
}

async function attendreChargement(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await attendreContenu(page).catch(() => undefined);
  await page.waitForTimeout(600);
}

/**
 * Fait defiler toute la page puis revient en haut, comme un visiteur: les
 * apparitions au defilement (titres mot par mot, images differees) sont alors
 * dans leur etat final. Sans cela, un mot encore cache dans son masque
 * d'animation passait pour un texte coupe.
 */
async function parcourirPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const sc =
      document.getElementById('main-content') ??
      [...document.querySelectorAll<HTMLElement>('body *')].find(
        (el) =>
          /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
          el.scrollHeight > el.clientHeight + 1 &&
          el.clientHeight > window.innerHeight * 0.6,
      ) ??
      document.scrollingElement;
    if (!sc) return;
    for (let y = 0; y <= sc.scrollHeight; y += sc.clientHeight * 0.7) {
      sc.scrollTop = y;
      await new Promise((r) => setTimeout(r, 120));
    }
    await new Promise((r) => setTimeout(r, 900));
    sc.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 300));
  });
}

/**
 * Double defilement: une zone qui defile DANS une autre zone qui defile (ou
 * dans le document qui defile). Une seule zone de defilement par page est le
 * contrat (regle 08); les listes explicitement defilantes portent
 * `data-defilement-voulu`.
 */
async function doublesDefilements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const defile = (el: Element): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return false;
      const r = el.getBoundingClientRect();
      return r.height >= 120 && r.width >= 120 && el.scrollHeight > el.clientHeight + 1;
    };
    const doc = document.scrollingElement;
    const docDefile = !!doc && doc.scrollHeight > window.innerHeight + 1;
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (!defile(el)) continue;
      if (el.closest('[role="dialog"], [role="listbox"], [role="menu"], [data-defilement-voulu]'))
        continue;
      let parent = el.parentElement;
      let imbrique = docDefile;
      while (parent && !imbrique) {
        if (defile(parent)) imbrique = true;
        parent = parent.parentElement;
      }
      if (!imbrique) continue;
      const nom = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].slice(0, 3).join('.')}`;
      out.push(`${nom} (${Math.round(el.getBoundingClientRect().height)}px)`);
    }
    return out;
  });
}

/** Cibles tactiles trop petites sur ecran tactile (regle 03 et WCAG 2.5.8). */
async function ciblesPetites(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const sel =
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="menuitem"]';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (el.closest('.sr-only, [aria-hidden="true"], nextjs-portal')) continue;
      // Lien dans une phrase (son parent porte aussi du texte): exempte par
      // WCAG 2.5.8 (cible en ligne), comme les liens d'un texte courant.
      const parent = el.parentElement;
      if (
        el.tagName === 'A' &&
        parent &&
        [...parent.childNodes].some(
          (n) => n !== el && n.nodeType === 3 && (n.textContent ?? '').trim().length > 1,
        )
      )
        continue;
      // Case/radio natif masque derriere un libelle cliquable.
      if (el instanceof HTMLInputElement && /checkbox|radio/.test(el.type) && el.labels?.length)
        continue;
      // 44 px pour un bouton, un champ ou un controle (regle 03, Apple/Google).
      // Un simple lien texte (ni role bouton, ni composant Button) suit le
      // critere WCAG 2.2 AA 2.5.8: 24 px.
      const lienTexte = el.tagName === 'A' && !el.matches('[role="button"], [data-slot="button"]');
      if (Math.min(r.width, r.height) >= (lienTexte ? 23.5 : 43.5)) continue;
      const nom = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 30);
      out.add(`"${nom}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return [...out];
  });
}

/**
 * Saut a l'interaction (le defaut vu par le proprietaire): choisir une option
 * d'un formulaire ne doit pas deplacer ce qui SUIT (pied de page, bouton
 * principal). Onglets et filtres sont exclus: changer de contenu est leur role.
 * Mesure: position du pied de page (ou fin de page) avant et apres le choix.
 */
async function sautsInteraction(page: Page): Promise<string[]> {
  const cibles = page.locator(
    'form [role="radio"][aria-checked="false"], [role="radiogroup"] [role="radio"][aria-checked="false"], form [role="checkbox"][aria-checked="false"], form input[type="radio"]:not(:checked), form input[type="checkbox"]:not(:checked)',
  );
  const n = Math.min(await cibles.count(), 6);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = cibles.nth(i);
    if (!(await c.isVisible().catch(() => false))) continue;
    const libelle = ((await c.textContent().catch(() => '')) ?? '').trim().slice(0, 30);
    const avant = await repere(page);
    await page.evaluate(() => {
      (window as unknown as { __sauts: unknown[] }).__sauts = [];
    });
    await c.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(450);
    const apres = await repere(page);
    const decal = await page.evaluate(() =>
      (window as unknown as { __sauts: Array<{ v: number }> }).__sauts.reduce((s, e) => s + e.v, 0),
    );
    const delta = Math.round(apres - avant);
    if (Math.abs(delta) > 2) {
      out.push(`"${libelle}": suite deplacee de ${delta}px, layout-shift ${decal.toFixed(3)}`);
    }
  }
  return out;
}

/** Position (dans le document) du bas du dernier bloc visible: pied de page ou fin de page. */
async function repere(page: Page): Promise<number> {
  return page.evaluate(() => {
    const pied = document.querySelector('footer');
    const sc = document.getElementById('main-content') ?? document.scrollingElement;
    if (pied) {
      const r = pied.getBoundingClientRect();
      return r.top + (sc?.scrollTop ?? 0);
    }
    return sc?.scrollHeight ?? 0;
  });
}

async function mesurerPage(
  browser: Browser,
  chemin: string,
  largeur: number,
  theme: Theme,
  connecte: boolean,
): Promise<void> {
  const ctx = await contexte(browser, largeur, theme, connecte);
  try {
    const page = await ctx.newPage();
    const rep = await page.goto(chemin, { waitUntil: 'domcontentloaded' });
    if (!rep || rep.status() >= 400) {
      expect.soft(rep?.status(), `${chemin}: page en erreur`).toBeLessThan(400);
      return;
    }
    await attendreChargement(page);
    // Saut au chargement mesure AVANT le defilement (le CLS ignore le defilement,
    // mais une image differee qui pousse le texte en cours de lecture compte).
    const sautsChargement = await page.evaluate(() =>
      (window as unknown as { __sauts: Array<{ v: number; input: boolean }> }).__sauts
        .filter((e) => !e.input)
        .reduce((s, e) => s + e.v, 0),
    );
    const sourcesSauts = await page.evaluate(() =>
      (
        window as unknown as { __sauts: Array<{ v: number; input: boolean; src: string[] }> }
      ).__sauts
        .filter((e) => !e.input && e.v > 0.01)
        .flatMap((e) => e.src)
        .slice(0, 6),
    );
    await parcourirPage(page);
    const casse = await mesurerCasse(page);
    const m: Mesure = {
      chemin,
      largeur,
      theme,
      debordementX: casse.debordementX,
      libellesCoupes: casse.libellesCoupes,
      doubleDefilement: await doublesDefilements(page),
      ciblesPetites: largeur < 1024 ? await ciblesPetites(page) : [],
      sautsChargement: Number(sautsChargement.toFixed(3)),
      sourcesSauts,
      sautsInteraction: theme === 'light' ? await sautsInteraction(page) : [],
    };
    rapporter(m);
    // RESP_CAPTURES=<dossier>: capture de chaque mesure (preuves jointes aux PR).
    if (process.env.RESP_CAPTURES) {
      const nom = `${chemin.replace(/\W+/g, '_') || 'accueil'}-${largeur}-${theme}.png`;
      await page.screenshot({ path: `${process.env.RESP_CAPTURES}/${nom}` });
    }
    const ou = `${chemin} a ${largeur}px (${theme})`;
    expect.soft(m.debordementX, `${ou}: la page defile de cote`).toBe(0);
    expect.soft(m.libellesCoupes, `${ou}: textes coupes`).toEqual([]);
    expect.soft(m.doubleDefilement, `${ou}: double defilement`).toEqual([]);
    expect.soft(m.ciblesPetites, `${ou}: cibles tactiles trop petites`).toEqual([]);
    // Seuil "bon" du CLS (web.dev): 0,1.
    expect.soft(m.sautsChargement, `${ou}: saut au chargement (CLS)`).toBeLessThanOrEqual(0.1);
    expect.soft(m.sautsInteraction, `${ou}: saut a l'interaction`).toEqual([]);
  } finally {
    await ctx.close();
  }
}

test.describe('10 - Responsive integral et stabilite', () => {
  test.beforeAll(async () => {
    test.skip(!hasSeedEnv(), 'JOURNEY_SUPABASE_URL/SERVICE_ROLE_KEY requis (base de TEST).');
    test.skip(!journeyEnv.supabaseAnonKey, 'JOURNEY_SUPABASE_ANON_KEY requis.');
    const seeded = await seedTenantWithMenu();
    await seedStaffForTenant(seeded.tenantId, [OWNER]);
    await seedOrderRow(seeded.tenantId, { orderNumber: 'JT-RESP-001' });
    const plan = await getAdmin()
      .from('tenants')
      .update({ subscription_plan: 'business', subscription_status: 'active' })
      .eq('id', seeded.tenantId);
    if (plan.error) throw new Error(`seed abonnement: ${plan.error.message}`);
    session = await sessionProprietaire();
  });

  test.afterAll(async () => {
    if (hasSeedEnv()) await teardownTenantBySlug();
  });

  const groupes: Array<[string, string[], boolean]> = [
    ['public', PAGES_PUBLIQUES, false],
    ['client', PAGES_CLIENT, false],
    ['admin', PAGES_ADMIN, true],
  ];
  for (const [groupe, pages, connecte] of groupes) {
    for (const chemin of pages) {
      test(`${groupe} ${chemin}`, async ({ browser }) => {
        test.setTimeout(600_000);
        for (const theme of THEMES)
          for (const largeur of LARGEURS_COMPLETES)
            await mesurerPage(browser, chemin, largeur, theme, connecte);
      });
    }
  }

  test('axe-core WCAG 2.2 target-size sur les pages publiques a 375px', async ({ browser }) => {
    test.setTimeout(600_000);
    for (const chemin of [...PAGES_PUBLIQUES, ...PAGES_CLIENT]) {
      const ctx = await contexte(browser, 375, 'light', false);
      try {
        const page = await ctx.newPage();
        await page.goto(chemin, { waitUntil: 'domcontentloaded' });
        await attendreChargement(page);
        const res = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
        const ecarts = res.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')));
        expect.soft(ecarts, `${chemin}: target-size`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});

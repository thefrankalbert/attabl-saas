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
 * Chaque page: 360, 375, 390, 768, 1024, 1280 et 1440 px, clair et sombre.
 * Echecs "doux": une largeur en echec ne masque pas les autres.
 * RESP_REPORT=<fichier>: chaque mesure en JSON par ligne, pour l'audit.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { appendFileSync } from 'node:fs';
import { hasSeedEnv, journeyEnv } from './fixtures/env';
import { OWNER } from './fixtures/personas';
import { sessionProprietaire, type SessionCookies } from './fixtures/session-cookies';
import {
  getAdmin,
  seedTenantWithMenu,
  seedStaffForTenant,
  seedOrderRow,
  teardownTenantBySlug,
} from './fixtures/seed';
import { mesurerCasse, attendreContenu } from './fixtures/visual';
import {
  observerSauts,
  lireSautsChargement,
  parcourirPage,
  doublesDefilements,
  ciblesPetites,
  sautsInteraction,
} from './fixtures/stabilite';
import { SIDEBAR_COOKIE, THEME_COOKIE } from '../../src/lib/admin-shell-prefs';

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

let session: SessionCookies | undefined;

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
      { name: SIDEBAR_COOKIE, value: String(largeur < 1024), domain, path: '/' },
      { name: THEME_COOKIE, value: theme, domain, path: '/' },
    ]);
  }
  await ctx.addInitScript(observerSauts);
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('attabl-admin-theme', t);
      sessionStorage.setItem('attabl_onboarding_dismissed', 'true');
    } catch {
      // stockage indisponible: valeurs par defaut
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
    const { cls: sautsChargement, sources: sourcesSauts } = await lireSautsChargement(page);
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
      sautsChargement: sautsChargement,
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
    session = await sessionProprietaire(OWNER);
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

  /**
   * Temoins: une page fabriquee AVEC chaque defaut doit etre vue par chaque
   * detecteur, et la meme page SANS defaut ne doit rien declencher. Un
   * detecteur qui ne peut que dire "rien a signaler" ne verifie rien.
   */
  test('temoins: chaque detecteur voit le defaut fabrique, et rien sur une page saine', async ({
    browser,
  }) => {
    const ctx = await contexte(browser, 375, 'light', false);
    try {
      const page = await ctx.newPage();
      const pageTest = (defauts: boolean): string => `<!doctype html><html><body style="margin:0">
        <p>Texte visible: seul un contenu peint compte comme saut.</p>
        <div style="width:${defauts ? 900 : 300}px;height:20px"></div>
        <div style="height:${defauts ? 2000 : 10}px"></div>
        <div style="height:300px;width:300px;overflow-y:auto"><div style="height:${defauts ? 900 : 100}px"></div></div>
        <button style="width:${defauts ? 20 : 44}px;height:${defauts ? 20 : 44}px">ok</button>
        <style>.zone{position:relative;height:36px;border:0}.zone::before{content:'';position:absolute;inset:-4px 0}</style>
        <button class="zone">zone elargie par decalage: 36 + 2 x 4 = 44 px</button>
        <form><label><input type="radio" name="r" onchange="document.getElementById('x').style.height='${defauts ? 200 : 0}px'"> A</label>
        <div id="x"></div></form><footer>fin</footer>
        </body></html>`;
      // Saut au chargement: un bloc insere en haut apres l'affichage.
      const sautCharge = `<script>addEventListener('load',()=>setTimeout(()=>{const d=document.createElement('div');d.style.height='400px';document.body.prepend(d);},700))</script>`;

      await page.goto(`data:text/html,${encodeURIComponent(pageTest(true) + sautCharge)}`);
      await page.waitForTimeout(1800);
      expect((await mesurerCasse(page)).debordementX).toBeGreaterThan(0);
      expect(await doublesDefilements(page)).not.toEqual([]);
      expect(await ciblesPetites(page)).not.toEqual([]);
      expect((await lireSautsChargement(page)).cls).toBeGreaterThan(0.1);
      expect(await sautsInteraction(page)).not.toEqual([]);

      await page.goto(`data:text/html,${encodeURIComponent(pageTest(false))}`);
      await page.waitForTimeout(800);
      expect((await mesurerCasse(page)).debordementX).toBe(0);
      expect(await doublesDefilements(page)).toEqual([]);
      expect(await ciblesPetites(page)).toEqual([]);
      expect(await sautsInteraction(page)).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  /**
   * Premiere visite sur un appareil (aucun cookie): le serveur ne connait pas la
   * largeur de l'ecran avant le premier affichage (Safari ne transmet aucun
   * indice client de largeur), donc la barre laterale peut se replier une fois
   * a 768 px. On verifie que la decision est memorisee: des la visite suivante,
   * aucun saut. Sur telephone et ordinateur, aucun saut des la premiere visite.
   */
  test('premiere visite: le choix est memorise et la visite suivante ne saute plus', async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    for (const largeur of [375, 768, 1280]) {
      const ctx = await browser.newContext({
        viewport: { width: largeur, height: HAUTEURS[largeur] },
        hasTouch: largeur < 1024,
        reducedMotion: 'reduce',
        ...(session ? { storageState: session as never } : {}),
      });
      try {
        await ctx.addInitScript(observerSauts);
        await ctx.addInitScript(() => {
          try {
            sessionStorage.setItem('attabl_onboarding_dismissed', 'true');
          } catch {
            // stockage indisponible
          }
        });
        const page = await ctx.newPage();
        await page.goto(ADMIN, { waitUntil: 'domcontentloaded' });
        await attendreChargement(page);
        const premiere = await lireSautsChargement(page);
        const cookies = await ctx.cookies();
        expect
          .soft(
            cookies.some((c) => c.name === SIDEBAR_COOKIE),
            `${largeur}px: choix de barre memorise`,
          )
          .toBe(true);
        expect
          .soft(
            cookies.some((c) => c.name === THEME_COOKIE),
            `${largeur}px: theme memorise`,
          )
          .toBe(true);
        if (largeur !== 768) {
          expect.soft(premiere.cls, `${largeur}px: premiere visite`).toBeLessThanOrEqual(0.1);
        }
        await page.reload({ waitUntil: 'domcontentloaded' });
        await attendreChargement(page);
        const suivante = await lireSautsChargement(page);
        expect.soft(suivante.cls, `${largeur}px: visite suivante`).toBeLessThanOrEqual(0.1);
      } finally {
        await ctx.close();
      }
    }
  });
});

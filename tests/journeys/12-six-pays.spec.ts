/**
 * Parcours 12: six pays d'Afrique de l'Ouest, controles par des valeurs.
 *
 * Le tableau PAYS est une non-regression: il fige ce que l'ecran affichait a
 * l'essai manuel du 25/12/2026. Il ne dit pas que la liste des moyens de
 * paiement est complete pour chaque pays.
 *
 * Pays, devise et fuseau ne sont PAS ecrits par le seed: on choisit le pays a
 * l'ecran Adresse de l'onboarding, puis le parcours envoie lui-meme la requete
 * de lancement avec le brouillon enregistre par le produit, et lit la base.
 *
 * Non vus ici: le bouton de lancement, la caisse (les moyens sont lus dans les
 * reglages, pas a l'encaissement), l'etat allume ou eteint de chaque moyen,
 * l'ajout au panier (le panier est pose dans le navigateur), le theme sombre
 * du menu client (il est toujours clair), le ticket imprime et la facture.
 *
 * Ordre normal seulement: le pays est choisi, puis la premiere commande est
 * prise. Le cas inverse n'est pas couvert ici, il a son propre essai ailleurs.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { hasSeedEnv, journeyEnv } from './fixtures/env';
import { OWNER, type Persona } from './fixtures/personas';
import { sessionProprietaire, type SessionCookies } from './fixtures/session-cookies';
import {
  getAdmin,
  seedTenantWithMenu,
  seedStaffForTenant,
  seedOrderRow,
  teardownTenantBySlug,
  type SeededMenu,
} from './fixtures/seed';
import { mesurerCasse, attendreContenu, viewport } from './fixtures/visual';
import { SIDEBAR_COOKIE, THEME_COOKIE } from '../../src/lib/admin-shell-prefs';

interface Pays {
  code: string;
  /** Nom tel qu'il est enregistre dans tenants.country. */
  nom: string;
  fuseau: string;
  /** Libelles des moyens de paiement, dans l'ordre de l'ecran. */
  moyens: string[];
  devise: 'XOF';
  /** Heure locale attendue pour INSTANT. */
  heure: string;
}

const ESPECES = 'Espèces';
const CARTE = 'Carte bancaire';
const WAVE = 'Wave';
const ORANGE = 'Orange Money';
const MOOV = 'Moov Money';
const MTN = 'MTN MoMo';

// Burkina Faso en premier: temoin.
const PAYS: Pays[] = [
  {
    code: 'BF',
    nom: 'Burkina Faso',
    fuseau: 'Africa/Ouagadougou',
    moyens: [ESPECES, CARTE, WAVE, ORANGE, MOOV],
    devise: 'XOF',
    heure: '12:00',
  },
  {
    code: 'CI',
    nom: "Côte d'Ivoire",
    fuseau: 'Africa/Abidjan',
    moyens: [ESPECES, CARTE, WAVE, ORANGE, MOOV, MTN],
    devise: 'XOF',
    heure: '12:00',
  },
  {
    code: 'ML',
    nom: 'Mali',
    fuseau: 'Africa/Bamako',
    moyens: [ESPECES, CARTE, WAVE, ORANGE, MOOV],
    devise: 'XOF',
    heure: '12:00',
  },
  {
    code: 'TG',
    nom: 'Togo',
    fuseau: 'Africa/Lome',
    moyens: [ESPECES, CARTE, MOOV],
    devise: 'XOF',
    heure: '12:00',
  },
  {
    code: 'BJ',
    nom: 'Bénin',
    fuseau: 'Africa/Porto-Novo',
    moyens: [ESPECES, CARTE, MOOV, MTN],
    devise: 'XOF',
    heure: '13:00',
  },
  {
    code: 'NE',
    nom: 'Niger',
    fuseau: 'Africa/Niamey',
    moyens: [ESPECES, CARTE, WAVE, MOOV],
    devise: 'XOF',
    heure: '13:00',
  },
];

const INSTANT = '2026-06-15T12:00:00Z';
/** Fuseau de l'appareil: aucun des six pays (UTC+9, INSTANT y vaut 21:00). */
const FUSEAU_APPAREIL = 'Asia/Tokyo';
const PRIX = 1180;

/** Compte dedie: les autres parcours gardent leur proprietaire a un restaurant. */
const PROPRIETAIRE: Persona = { ...OWNER, email: 'owner+six-pays@journey.test' };

let session: SessionCookies | undefined;

const slugDe = (p: Pays): string => `six-pays-${p.code.toLowerCase()}`;

async function preparer(p: Pays): Promise<SeededMenu> {
  const menu = await seedTenantWithMenu({ slug: slugDe(p), price: PRIX });
  const db = getAdmin();
  // La TVA s'active a la main: 18 % est pose ici pour controler le CALCUL du
  // panier, ce n'est pas un reglage par pays. Ecrit avant toute lecture de page.
  const { error } = await db
    .from('tenants')
    .update({
      // Installation a faire: finie (defaut du seed), /onboarding renvoie a l'espace.
      onboarding_completed: false,
      enable_tax: true,
      tax_rate: 18,
      subscription_plan: 'business',
      subscription_status: 'active',
    })
    .eq('id', menu.tenantId);
  if (error) throw new Error(`seed pays ${p.code}: ${error.message}`);
  await seedStaffForTenant(menu.tenantId, [PROPRIETAIRE]);
  // Brouillon qui rouvre l'onboarding directement sur l'ecran Adresse.
  const brouillon = await db
    .from('onboarding_progress')
    .upsert(
      { tenant_id: menu.tenantId, step: 1, draft: { _phase: 1, _subScreen: 2 } },
      { onConflict: 'tenant_id' },
    );
  if (brouillon.error) throw new Error(`seed brouillon ${p.code}: ${brouillon.error.message}`);
  return menu;
}

async function lireRestaurant(tenantId: string): Promise<{
  country: string | null;
  currency: string | null;
  supported_currencies: string[] | null;
  timezone: string | null;
}> {
  const { data, error } = await getAdmin()
    .from('tenants')
    .select('country, currency, supported_currencies, timezone')
    .eq('id', tenantId)
    .single();
  if (error) throw new Error(`lecture restaurant: ${error.message}`);
  return data;
}

async function lireBrouillon(tenantId: string): Promise<Record<string, unknown>> {
  const { data, error } = await getAdmin()
    .from('onboarding_progress')
    .select('draft')
    .eq('tenant_id', tenantId)
    .single();
  if (error) throw new Error(`lecture brouillon: ${error.message}`);
  return (data.draft ?? {}) as Record<string, unknown>;
}

/** Le produit deduit devise et fuseau du pays choisi: onboarding puis lancement. */
async function choisirLePays(page: Page, p: Pays, tenantId: string): Promise<void> {
  // Temoin negatif: avant le choix, la base porte ses valeurs par defaut.
  expect(await lireRestaurant(tenantId), `${p.code}: avant le choix`).toEqual({
    country: 'Cameroun',
    currency: 'XAF',
    supported_currencies: ['XAF'],
    timezone: 'Africa/Douala',
  });
  const site = `?site=${slugDe(p)}`;
  await ouvrir(page, `/onboarding${site}`);
  // Le message dit ou l'on est arrive: une redirection se lit dans l'adresse.
  await expect(
    page.locator('#country'),
    `${p.code}: liste Pays absente sur ${page.url()} : ${await apercu(page)}`,
  ).toBeVisible({ timeout: 20_000 });
  // Temoin negatif: aucune devise n'est proposee avant le choix du pays.
  const devise = page.locator('#details-currency');
  await expect(devise, `${p.code}: devise avant le choix`).not.toContainText(p.devise);
  await page.locator('#country').click();
  await page.getByRole('option', { name: p.nom, exact: true }).click();
  await expect(devise, `${p.code}: devise proposee apres le choix`).toContainText(p.devise);
  // L'enregistrement automatique ecrit le restaurant, puis le brouillon: on
  // attend le brouillon, ecrit en dernier, avant de lancer avec lui.
  await expect
    .poll(async () => lireBrouillon(tenantId), { timeout: 30_000 })
    .toMatchObject({ country: p.nom, currency: p.devise });
  expect((await lireRestaurant(tenantId)).country, `${p.code}: pays enregistre`).toBe(p.nom);
  const brouillon = await lireBrouillon(tenantId);
  const reponse = await page.evaluate(
    async ({ url, corps }) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: corps,
      });
      return { statut: res.status, texte: await res.text() };
    },
    { url: `/api/onboarding/complete${site}`, corps: JSON.stringify({ data: brouillon }) },
  );
  expect(reponse.statut, `${p.code}: lancement ${reponse.texte}`).toBe(200);

  expect(await lireRestaurant(tenantId), `${p.code}: reglages deduits du pays`).toEqual({
    country: p.nom,
    currency: p.devise,
    supported_currencies: [p.devise],
    timezone: p.fuseau,
  });
}

async function contexte(
  browser: Browser,
  largeur: 375 | 1440,
  theme: 'light' | 'dark',
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    baseURL: journeyEnv.baseURL,
    viewport: viewport(largeur),
    colorScheme: theme,
    locale: 'fr-FR',
    timezoneId: FUSEAU_APPAREIL,
    reducedMotion: 'reduce',
    hasTouch: largeur < 1024,
    ...(session ? { storageState: session as never } : {}),
  });
  // Un element introuvable echoue en 20 s avec son nom, pas au bout du test.
  ctx.setDefaultTimeout(20_000);
  const domain = new URL(journeyEnv.baseURL).hostname;
  await ctx.addCookies([
    { name: SIDEBAR_COOKIE, value: String(largeur < 1024), domain, path: '/' },
    { name: THEME_COOKIE, value: theme, domain, path: '/' },
  ]);
  await ctx.addInitScript((t) => {
    localStorage.setItem('attabl-admin-theme', t);
  }, theme);
  return ctx;
}

/** Debut du texte de la page, pour qu'un echec dise ce qui etait a l'ecran. */
async function apercu(page: Page): Promise<string> {
  const texte = await page.locator('body').innerText();
  return texte.replace(/\s+/g, ' ').slice(0, 300);
}

async function ouvrir(page: Page, chemin: string): Promise<void> {
  const rep = await page.goto(chemin, { waitUntil: 'domcontentloaded' });
  expect(rep?.status(), chemin).toBeLessThan(400);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await attendreContenu(page);
}

/** Reglages > Facturation: devise et moyens de paiement, liste exacte. */
async function controlerFacturation(page: Page, p: Pays): Promise<void> {
  await ouvrir(page, `/sites/${slugDe(p)}/admin/settings?tab=billing`);
  await expect.soft(page.locator('#currency'), `${p.code}: devise`).toContainText(p.devise);
  const interrupteurs = page.locator('[role="switch"][id^="pm-"]');
  await expect
    .soft(interrupteurs.first(), `${p.code}: moyens affiches`)
    .toBeVisible({ timeout: 15_000 });
  const libelles = await interrupteurs.evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label')),
  );
  expect.soft(libelles, `${p.code}: moyens de paiement`).toEqual(p.moyens);
}

/** Page Commandes: heure du restaurant, quel que soit l'appareil. */
async function controlerHeure(page: Page, p: Pays, commande: string): Promise<void> {
  await ouvrir(page, `/sites/${slugDe(p)}/admin/orders`);
  // Temoin de l'emulation: l'appareil n'est pas a l'heure du restaurant.
  const heureAppareil = await page.evaluate((iso) => new Date(iso).getHours(), INSTANT);
  expect(heureAppareil, 'fuseau de l appareil').toBe(21);
  const ligne = page.getByRole('row').filter({ hasText: commande });
  await expect.soft(ligne, `${p.code}: heure (${p.fuseau})`).toContainText(p.heure);
  // Temoin negatif: au meme instant, UTC+0 (Burkina) et UTC+1 (Benin) different.
  const autre = p.heure === '12:00' ? '13:00' : '12:00';
  await expect.soft(ligne, `${p.code}: pas l'heure de l'autre zone`).not.toContainText(autre);
}

/** Panier client: 1 180 + TVA 18 % = 1 392. */
async function controlerPanier(page: Page, p: Pays, menu: SeededMenu): Promise<void> {
  const slug = slugDe(p);
  await page.addInitScript(
    ({ cle, resto, article }) => {
      localStorage.setItem(`${cle}_cart`, JSON.stringify([article]));
      localStorage.setItem(`${cle}_cart_restaurant_id`, resto);
    },
    {
      cle: `attabl_${slug}`,
      resto: menu.tenantId,
      article: { id: menu.menuItemId, name: menu.itemName, price: menu.price, quantity: 1 },
    },
  );
  await ouvrir(page, `/sites/${slug}/cart`);
  const recap = page.locator('section').filter({ hasText: 'TVA (18%)' });
  await expect.soft(recap, `${p.code}: sous-total`).toContainText(/Sous-total\s*1\s180\s*FCFA/);
  await expect.soft(recap, `${p.code}: TVA`).toContainText(/TVA \(18%\)\s*212\s*FCFA/);
  await expect.soft(recap, `${p.code}: total`).toContainText(/Total\s*1\s392\s*FCFA/);
}

/**
 * 375 px: Commandes en clair puis en sombre, menu client en clair (il n'a pas
 * de theme sombre). Ni defilement de cote, ni texte coupe.
 */
async function controlerTelephone(
  browser: Browser,
  p: Pays,
  menu: SeededMenu,
  commande: string,
): Promise<void> {
  const commandes = `/sites/${slugDe(p)}/admin/orders`;
  const passes: Array<['light' | 'dark', string, string]> = [
    ['light', commandes, commande],
    ['light', `/sites/${slugDe(p)}/menu`, menu.itemName],
    ['dark', commandes, commande],
  ];
  for (const [theme, chemin, repere] of passes) {
    const ctx = await contexte(browser, 375, theme);
    try {
      const page = await ctx.newPage();
      await ouvrir(page, chemin);
      const ou = `${chemin} a 375px (${theme})`;
      // La page mesuree est bien la bonne, pas un ecran d'erreur.
      await expect.soft(page.getByText(repere).first(), ou).toBeVisible();
      if (chemin === commandes) {
        // Le theme demande est bien celui qui est applique.
        await expect
          .soft(page.locator('.admin-shell.dark'), `${ou}: theme applique`)
          .toHaveCount(theme === 'dark' ? 1 : 0);
      }
      const casse = await mesurerCasse(page);
      expect.soft(casse.debordementX, `${ou}: la page defile de cote`).toBe(0);
      expect.soft(casse.libellesCoupes, `${ou}: textes coupes`).toEqual([]);
    } finally {
      await ctx.close();
    }
  }
}

test.describe('12 - Six pays', () => {
  test.beforeAll(async () => {
    test.skip(!hasSeedEnv(), 'JOURNEY_SUPABASE_URL/SERVICE_ROLE_KEY requis (base de TEST).');
    test.skip(!journeyEnv.supabaseAnonKey, 'JOURNEY_SUPABASE_ANON_KEY requis.');
  });

  for (const p of PAYS) {
    test(`${p.code} ${p.nom}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const commande = `SIX-${p.code}`;
      try {
        const menu = await preparer(p);
        // Apres le seed: seedStaffForTenant reecrit le mot de passe du compte,
        // ce qui ferme toute session ouverte avant.
        session = await sessionProprietaire(PROPRIETAIRE);
        const ctx = await contexte(browser, 1440, 'light');
        try {
          const page = await ctx.newPage();
          await choisirLePays(page, p, menu.tenantId);
          // Apres le choix du pays: la devise d'un restaurant qui a deja une
          // commande ne change plus (trg_tenants_devise_figee).
          await seedOrderRow(menu.tenantId, {
            orderNumber: commande,
            total: PRIX,
            createdAt: INSTANT,
          });
          await controlerFacturation(page, p);
          await controlerHeure(page, p, commande);
          await controlerPanier(page, p, menu);
        } finally {
          await ctx.close();
        }
        await controlerTelephone(browser, p, menu, commande);
      } finally {
        await teardownTenantBySlug(slugDe(p));
      }
    });
  }
});

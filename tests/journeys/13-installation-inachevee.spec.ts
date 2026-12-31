/**
 * Parcours 13: un proprietaire qui n'a pas fini son installation.
 *
 * Defaut du 2026-12-31: il entrait dans son espace, prenait une commande en XAF
 * (defaut de la base), et la base figeait la devise: l'installation ne pouvait
 * plus finir dans un pays en XOF. Joue sur la vraie base (declencheur
 * trg_tenants_devise_figee).
 */
import { test, expect, type Browser, type Page, type TestInfo } from '@playwright/test';
import { hasSeedEnv, journeyEnv } from './fixtures/env';
import { OWNER, RESTAURANT_TEAM, loginPersonaForSlug, type Persona } from './fixtures/personas';
import {
  getAdmin,
  seedOrderRow,
  seedStaffForTenant,
  seedTenantWithMenu,
  teardownTenantBySlug,
} from './fixtures/seed';
import { mesurerCasse } from './fixtures/visual';

test.describe.serial('13 - Installation inachevee', () => {
  test.setTimeout(180_000);

  const slug = `${journeyEnv.tenantSlug}-inachevee`;
  const SERVER = RESTAURANT_TEAM.find((p) => p.key === 'server') as Persona;
  let tenantId = '';

  test.beforeAll(async () => {
    test.skip(!hasSeedEnv(), 'JOURNEY_SUPABASE_URL/SERVICE_ROLE_KEY requis (base de TEST).');
    tenantId = (await seedTenantWithMenu({ slug })).tenantId;
    const { error } = await getAdmin()
      .from('tenants')
      .update({ onboarding_completed: false })
      .eq('id', tenantId);
    if (error) throw new Error(`installation inachevee: ${error.message}`);
    await seedStaffForTenant(tenantId, [OWNER, SERVER]);
  });

  test.afterAll(async () => {
    if (hasSeedEnv()) await teardownTenantBySlug(slug);
  });

  /**
   * Ouvre l'espace du restaurant et attend l'adresse ou l'on arrive vraiment. Rend
   * toutes les adresses traversees (redirections du serveur et du navigateur): un
   * aller-retour par /onboarding finit au bon endroit, seule cette liste le montre.
   */
  async function ouvrirEspace(
    browser: Browser,
    p: Persona,
    arrivee: RegExp,
    {
      restaurant = slug,
      page: chemin = '',
      verifier = async () => undefined,
      affichages = [[1280, 'light']],
    }: {
      restaurant?: string;
      page?: string;
      verifier?: (page: Page) => Promise<void>;
      affichages?: Array<[number, 'light' | 'dark']>;
    } = {},
  ): Promise<string[]> {
    const traversees: string[] = [];
    const api = await loginPersonaForSlug(p, restaurant);
    const storageState = await api.storageState();
    await api.dispose();
    for (const [width, colorScheme] of affichages) {
      const ctx = await browser.newContext({
        baseURL: journeyEnv.baseURL,
        viewport: { width, height: 800 },
        storageState,
        locale: 'fr-FR',
        colorScheme,
        reducedMotion: 'reduce',
      });
      try {
        const page = await ctx.newPage();
        page.on('request', (q) => {
          if (q.isNavigationRequest() && q.frame() === page.mainFrame()) traversees.push(q.url());
        });
        page.on('framenavigated', (f) => {
          if (f === page.mainFrame()) traversees.push(f.url());
        });
        await page.goto(`/sites/${restaurant}/admin${chemin}`);
        await page.waitForURL(arrivee, { timeout: 60_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        // Toujours la apres le chargement: aucune boucle ne repart ailleurs.
        expect(page.url()).toMatch(arrivee);
        await verifier(page);
      } finally {
        await ctx.close();
      }
    }
    return traversees;
  }

  const TOUS: Array<[number, 'light' | 'dark']> = [
    [375, 'light'],
    [375, 'dark'],
    [1280, 'light'],
    [1280, 'dark'],
  ];

  const capturer = (info: TestInfo, nom: string) => async (page: Page) => {
    const largeur = page.viewportSize()?.width;
    const sombre = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    const titre = `${nom}-${largeur}-${sombre ? 'sombre' : 'clair'}`;
    const casse = await mesurerCasse(page);
    expect.soft(casse.debordementX, `${titre}: debordement`).toBe(0);
    await info.attach(titre, { body: await page.screenshot(), contentType: 'image/png' });
  };

  const INSTALLATION = new RegExp(`/onboarding\\?site=${slug}$`);
  const ESPACE = new RegExp(`/sites/${slug}/admin`);

  async function lancer(country: string, currency: string) {
    const api = await loginPersonaForSlug(OWNER, slug);
    const res = await api.post(`/api/onboarding/complete?site=${slug}`, {
      data: { data: { country, currency, tableConfigMode: 'skip' } },
    });
    const { error } = (await res.json()) as { error?: string };
    await api.dispose();
    return { status: res.status(), error };
  }

  test('le proprietaire arrive sur l installation de ce restaurant', async ({ browser }, info) => {
    const adresses = await ouvrirEspace(browser, OWNER, INSTALLATION, {
      verifier: capturer(info, 'installation'),
      affichages: TOUS,
    });
    // Temoin du dernier essai: un passage par l'installation est bien vu ici.
    expect(adresses.filter((a) => a.includes('/onboarding'))).not.toEqual([]);
  });

  test('il peut payer sans finir, puis revient a l installation', async ({ browser }) => {
    const abonnement = '/subscription';
    await ouvrirEspace(browser, OWNER, new RegExp(`/sites/${slug}/admin${abonnement}$`), {
      page: abonnement,
      verifier: async (page) => {
        // Navigation interne: le layout ne se rejoue pas, la garde si.
        await page.locator(`a[href$="/sites/${slug}/admin"]`).first().click();
        await page.waitForURL(INSTALLATION, { timeout: 60_000 });
      },
    });
  });

  test('un serveur entre dans l espace', async ({ browser }) => {
    await ouvrirEspace(browser, SERVER, ESPACE);
  });

  // Restaurant a part, essai expire des sa creation: le cache du proxy n'a jamais
  // connu un autre etat.
  test('essai expire: le proprietaire atteint l abonnement', async ({ browser }) => {
    const expire = `${slug}-expire`;
    try {
      const { tenantId: id } = await seedTenantWithMenu({ slug: expire });
      const { error } = await getAdmin()
        .from('tenants')
        .update({ onboarding_completed: false, trial_ends_at: '2026-01-01T00:00:00Z' })
        .eq('id', id);
      if (error) throw new Error(error.message);
      await seedStaffForTenant(id, [OWNER]);
      await ouvrirEspace(browser, OWNER, new RegExp(`/sites/${expire}/admin/subscription`), {
        restaurant: expire,
      });
    } finally {
      await teardownTenantBySlug(expire);
    }
  });

  test('devise figee par une commande: refus clair, pas une erreur 500', async () => {
    await seedOrderRow(tenantId);
    expect(await lancer('Burkina Faso', 'XOF')).toEqual({ status: 409, error: 'CURRENCY_LOCKED' });
  });

  test('installation finie: le proprietaire entre tout de suite, sans boucle', async ({
    browser,
  }, info) => {
    // Ouvert juste avant le lancement: tout cache du restaurant dit "inacheve".
    await ouvrirEspace(browser, OWNER, INSTALLATION);
    expect((await lancer('Cameroun', 'XAF')).status).toBe(200);
    const adresses = await ouvrirEspace(browser, OWNER, ESPACE, {
      verifier: capturer(info, 'espace'),
      affichages: TOUS,
    });
    // Le layout doit lire la base, jamais un cache en retard.
    expect(adresses.filter((a) => a.includes('/onboarding'))).toEqual([]);
  });
});

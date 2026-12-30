/**
 * Parcours 11: un client gele reste ouvert pendant que son paiement arrive.
 *
 * Tout passe par le VRAI ecran de la console, avec un super administrateur en
 * double authentification, sur la base locale: essai termine et gele ->
 * commande refusee -> "Garder ouvert" -> commande acceptee -> gel de la nuit
 * sans effet -> prolongation -> abonnement paye.
 */
import { createHmac } from 'node:crypto';
import {
  test,
  expect,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { hasSeedEnv, journeyEnv } from './fixtures/env';
import { newApiContextForSlug } from './fixtures/personas';
import {
  getAdmin,
  seedTenantWithMenu,
  seedZoneAndTable,
  teardownTenantBySlug,
  type SeededMenu,
} from './fixtures/seed';
import type { SessionCookies } from './fixtures/session-cookies';
import { sessionSuperAdmin } from './fixtures/super-admin';
import { mesurerCasse, viewport } from './fixtures/visual';

const JOUR = 24 * 60 * 60 * 1000;
const HOTEL = 'console-hotel';
const ECHEANCE = 'console-echeance';
const AUTRES = ['console-essai', 'console-paye', 'console-suspendu', ECHEANCE];
const dans = (jours: number) => new Date(Date.now() + jours * JOUR).toISOString();

let session: SessionCookies;
let hotel: SeededMenu;
let jetonTable = '';

async function etat() {
  const { data, error } = await getAdmin()
    .from('tenants')
    .select('subscription_status, is_active, freeze_reason, trial_ends_at, subscription_plan')
    .eq('id', hotel.tenantId)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function commander(): Promise<number> {
  const ctx = await newApiContextForSlug(HOTEL);
  try {
    const res = await ctx.post('/api/orders', {
      data: {
        items: [{ id: hotel.menuItemId, name: hotel.itemName, price: hotel.price, quantity: 1 }],
        tableNumber: '1',
        service_type: 'dine_in',
        table_token: jetonTable,
      },
    });
    return res.status();
  } finally {
    await ctx.dispose();
  }
}

async function console_(
  browser: Browser,
  largeur = 1280,
  sombre = false,
  onglet = 'Restaurants',
): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: journeyEnv.baseURL,
    viewport: viewport(largeur),
    storageState: session as never,
    locale: 'fr-FR',
    colorScheme: sombre ? 'dark' : 'light',
  });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        'nextjs-portal, [data-agentation-portal], [data-feedback-toolbar] { display: none !important; }' +
        ' *, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.appendChild(style);
    });
  });
  const page = await ctx.newPage();
  await page.goto('/admin/platform');
  await expect(page.getByRole('heading', { name: 'Console plateforme' })).toBeVisible();
  // Le titre vient du serveur: sans attendre la suite, un clic partirait avant
  // que les boutons repondent.
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
  // La console suit le theme du tableau de bord (cookie, sinon le systeme:
  // `colorScheme` ci-dessus). Elle s'ouvre sur les echeances.
  await page.getByRole('tab', { name: onglet }).click();
  return page;
}

const ligne = (page: Page, nom: string) =>
  page.locator('main li').filter({ has: page.getByText(nom, { exact: true }) });

/** Espace entre deux boutons, empiles (telephone) ou cote a cote. */
async function ecart(a: Locator, b: Locator): Promise<number> {
  const [x, y] = [await a.boundingBox(), await b.boundingBox()];
  if (!x || !y) throw new Error('bouton absent');
  return Math.max(
    x.x - (y.x + y.width),
    y.x - (x.x + x.width),
    x.y - (y.y + y.height),
    y.y - (x.y + x.height),
  );
}

async function capturer(page: Page, info: TestInfo, nom: string): Promise<void> {
  const casse = await mesurerCasse(page);
  expect.soft(casse.debordementX, `${nom}: debordement`).toBe(0);
  expect.soft(casse.libellesCoupes, `${nom}: libelles coupes`).toEqual([]);
  await info.attach(nom, { body: await page.screenshot(), contentType: 'image/png' });
}

test.describe.serial('11 - Console: garder ouvert en attendant le paiement', () => {
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    test.skip(!hasSeedEnv() || !journeyEnv.supabaseAnonKey, 'Base locale des parcours requise.');
    test.setTimeout(180_000);
    session = await sessionSuperAdmin();
    hotel = await seedTenantWithMenu({ slug: HOTEL });
    const { tableId } = await seedZoneAndTable(hotel.tenantId);
    jetonTable = createHmac('sha256', process.env.QR_TABLE_SIGNING_SECRET ?? '')
      .update(`v1:${hotel.tenantId}:${tableId}:1`)
      .digest('base64url')
      .slice(0, 22);
    const db = getAdmin();
    const maj = async (slug: string, champs: Record<string, unknown>) => {
      const { error } = await db.from('tenants').update(champs).eq('slug', slug);
      if (error) throw new Error(`${slug}: ${error.message}`);
    };
    await maj(HOTEL, {
      name: 'Hotel du Fleuve',
      subscription_status: 'frozen',
      freeze_reason: 'trial_expired',
      is_active: false,
      trial_ends_at: dans(-2),
    });
    for (const slug of AUTRES) await seedTenantWithMenu({ slug });
    await maj(ECHEANCE, {
      name: 'Grill du Sahel',
      subscription_status: 'frozen',
      freeze_reason: 'trial_expired',
      is_active: false,
      trial_ends_at: dans(-2),
    });
    await maj('console-essai', {
      name: 'Chez Awa',
      subscription_status: 'trial',
      trial_ends_at: dans(5),
    });
    await maj('console-paye', {
      name: 'Le Baobab',
      subscription_status: 'active',
      subscription_plan: 'pro',
      subscription_current_period_end: dans(20),
    });
    await maj('console-suspendu', {
      name: 'La Terrasse',
      subscription_status: 'active',
      is_active: false,
      suspended_at: dans(-1),
    });
  });

  test.afterAll(async () => {
    if (!hasSeedEnv()) return;
    for (const slug of [HOTEL, ...AUTRES]) await teardownTenantBySlug(slug);
  });

  test('un essai termine se lit comme tel, avec les deux gestes qui marchent', async ({
    browser,
  }, info) => {
    expect(await commander(), 'gele: commande refusee').toBeGreaterThanOrEqual(400);
    for (const largeur of [375, 1280]) {
      for (const sombre of [false, true]) {
        const page = await console_(browser, largeur, sombre);
        const l = ligne(page, 'Hotel du Fleuve');
        await expect(l.getByText('Essai terminé', { exact: true })).toBeVisible();
        await expect(l.getByRole('button', { name: /Garder ouvert/ })).toBeVisible();
        await expect(l.getByRole('button', { name: 'Abonnement' })).toBeVisible();
        await expect(l.getByRole('button', { name: 'Réactiver' })).toHaveCount(0);
        const nom = `${largeur}-${sombre ? 'sombre' : 'clair'}`;
        // Sur telephone, l'hotel est sous la ligne de flottaison: la capture le montre.
        await l.scrollIntoViewIfNeeded();
        await capturer(page, info, `liste-${nom}`);
        await l.getByRole('button', { name: /Garder ouvert/ }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await capturer(page, info, `fenetre-${nom}`);
        await page.context().close();
      }
    }
    // Temoins: suspendu garde "Reactiver", paye n'a rien a attendre.
    const page = await console_(browser);
    await expect(
      ligne(page, 'La Terrasse').getByRole('button', { name: 'Réactiver' }),
    ).toBeVisible();
    await expect(
      ligne(page, 'Le Baobab').getByRole('button', { name: /Garder ouvert/ }),
    ).toHaveCount(0);
    await page.context().close();
  });

  test('garde ouvert: les commandes repartent et le gel de la nuit ne le referme pas', async ({
    browser,
    request,
  }, info) => {
    const page = await console_(browser);
    await ligne(page, 'Hotel du Fleuve')
      .getByRole('button', { name: /Garder ouvert/ })
      .click();
    const fenetre = page.getByRole('dialog');
    const valider = fenetre.getByRole('button', { name: 'Garder ouvert', exact: true });

    await valider.click();
    await expect(fenetre.getByText('Choisissez le moyen de paiement attendu')).toBeVisible();
    expect((await etat()).subscription_status, 'rien ecrit sans moyen').toBe('frozen');

    await fenetre.getByLabel('Paiement attendu par').click();
    await page.getByRole('option', { name: 'Virement' }).click();
    await fenetre.getByLabel('Note interne (facultatif)').fill('Virement annonce par la direction');
    await valider.click();
    await expect(page.getByText(/Restaurant ouvert jusqu'au/)).toBeVisible();

    const apres = await etat();
    expect(apres).toMatchObject({
      subscription_status: 'trial',
      is_active: true,
      freeze_reason: null,
    });
    // Toute la journee annoncee, pas l'heure du clic.
    expect(new Date(apres.trial_ends_at as string).toISOString()).toBe(
      `${dans(15).slice(0, 10)}T23:59:00.000Z`,
    );
    await expect(ligne(page, 'Hotel du Fleuve').getByText('Essai', { exact: true })).toBeVisible();
    await capturer(page, info, 'apres-1280-clair');
    await page.context().close();

    expect([200, 201], 'la commande repart').toContain(await commander());

    const cron = await request.get('/api/cron/freeze-expired-trials', {
      headers: { authorization: `Bearer ${process.env.JOURNEY_CRON_SECRET}` },
    });
    expect(cron.status(), await cron.text()).toBe(200);
    expect((await etat()).subscription_status, 'le gel de la nuit').toBe('trial');
  });

  test('renouvellement: garde ouvert avec sa formule, puis averti avant de confirmer', async ({
    browser,
  }, info) => {
    const db = getAdmin();
    const lire = async () => {
      const { data, error } = await db
        .from('tenants')
        .select(
          'id, subscription_status, subscription_plan, is_active, trial_ends_at, subscription_current_period_start, subscription_current_period_end',
        )
        .eq('slug', 'console-paye')
        .single();
      if (error) throw new Error(error.message);
      return data;
    };
    const { data: compte } = await db
      .from('admin_users')
      .select('user_id')
      .eq('is_super_admin', true)
      .limit(1)
      .single();
    const { id, trial_ends_at } = await lire();
    // Un mois paye il y a 33 jours: la periode vient de finir.
    await db.from('tenants').update({ subscription_current_period_end: null }).eq('id', id);
    const paye = await db.rpc('manual_activate_subscription', {
      p_tenant_id: id,
      p_plan: 'pro',
      p_months: 1,
      p_amount: 79000,
      p_currency: 'XOF',
      p_method: 'bank_transfer',
      p_ref: 'VIR-PRECEDENT',
      p_note: null,
      p_actor: compte?.user_id,
      p_actor_email: null,
      p_ip: null,
      p_user_agent: null,
      p_now: dans(-33),
    });
    expect(paye.data, JSON.stringify(paye.error)).toMatchObject({ outcome: 'applied' });
    const avant = await lire();

    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      const l = ligne(page, 'Le Baobab');
      await l.getByRole('button', { name: /Garder ouvert/ }).click();
      const fenetre = page.getByRole('dialog');
      await fenetre.getByLabel('Paiement attendu par').click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await fenetre.getByRole('button', { name: 'Garder ouvert', exact: true }).click();
      await expect(page.getByText(/Restaurant ouvert jusqu'au/)).toBeVisible();
      await expect(l.getByText(/Gardé ouvert jusqu'au .*, paiement attendu/)).toBeVisible();
      await expect(l.getByText('Actif', { exact: true })).toBeVisible();
      await l.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capturer(page, info, `renouvellement-attente-${nom}`);
      await page.context().close();
    }
    expect(await lire(), 'formule et dates payees inchangees').toEqual({ ...avant, trial_ends_at });
    const gel = await db.rpc('mm_freeze_overdue', {
      p_now: dans(5),
      p_grace: '3 days',
      p_pending_grace: '72 hours',
      p_limit: 100,
    });
    expect(gel.error).toBeNull();
    expect((await lire()).subscription_status, 'le gel respecte l attente').toBe('active');

    // Attente plus longue que le mois paye: la fenetre le dit avant de confirmer.
    const { error } = await db
      .from('subscription_payment_waits')
      .update({ period_start: dans(-40) })
      .eq('tenant_id', id)
      .is('closed_at', null);
    expect(error).toBeNull();
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      await ligne(page, 'Le Baobab').getByRole('button', { name: 'Abonnement' }).click();
      const fenetre = page.getByRole('dialog');
      await expect(fenetre.getByLabel('Formule', { exact: true })).toHaveText('Pro');
      await fenetre.getByLabel('Montant reçu').fill('79000');
      await fenetre.getByLabel('Moyen de paiement').click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await fenetre.getByLabel('Référence du reçu').fill('VIR-RENOUVELLEMENT');
      await fenetre.getByRole('button', { name: "Vérifier avant d'activer" }).click();
      const averti = fenetre.getByText(/ne seront pas comptés/);
      await averti.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(averti).toBeInViewport({ ratio: 1 });
      await capturer(page, info, `renouvellement-avertissement-${nom}`);
      if (largeur === 1280) {
        await fenetre.getByRole('button', { name: "Confirmer l'activation" }).click();
        await expect(page.getByText(/Abonnement activé jusqu'au/)).toBeVisible();
      }
      await page.context().close();
    }
    const apres = await lire();
    expect(apres).toMatchObject({ subscription_status: 'active', subscription_plan: 'pro' });
    expect(apres.subscription_current_period_start?.slice(0, 10)).toBe(dans(0).slice(0, 10));
  });

  test('une reference deja utilisee ailleurs est refusee, en rouge', async ({ browser }, info) => {
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      await ligne(page, 'Hotel du Fleuve').getByRole('button', { name: 'Abonnement' }).click();
      const fenetre = page.getByRole('dialog');
      await fenetre.getByLabel('Formule', { exact: true }).click();
      await page.getByRole('option', { name: 'Pro', exact: true }).click();
      await fenetre.getByLabel('Montant reçu').fill('79000');
      await fenetre.getByLabel('Moyen de paiement').click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await fenetre.getByLabel('Référence du reçu').fill('VIR-RENOUVELLEMENT');
      await fenetre.getByRole('button', { name: "Vérifier avant d'activer" }).click();
      await fenetre.getByRole('button', { name: "Confirmer l'activation" }).click();
      const refus = fenetre.getByRole('alert').filter({ hasText: 'déjà servi' });
      await expect(refus).toBeVisible();
      await refus.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(refus).toBeInViewport({ ratio: 1 });
      await expect(refus).toHaveClass(/text-status-error/);
      await capturer(page, info, `refus-reference-${nom}`);
      await page.context().close();
    }
  });

  test('une prolongation repetee laisse une seconde ligne de journal', async ({ browser }) => {
    const page = await console_(browser);
    await ligne(page, 'Hotel du Fleuve')
      .getByRole('button', { name: /Garder ouvert/ })
      .click();
    const fenetre = page.getByRole('dialog');
    await expect(fenetre.getByText('Déjà gardé ouvert 1 fois.')).toBeVisible();
    await fenetre.getByLabel("Durée, à partir d'aujourd'hui").click();
    await page.getByRole('option', { name: '30 jours' }).click();
    await fenetre.getByLabel('Paiement attendu par').click();
    await page.getByRole('option', { name: 'Chèque' }).click();
    await fenetre.getByRole('button', { name: 'Garder ouvert', exact: true }).click();
    await expect(page.getByText(/Restaurant ouvert jusqu'au/)).toBeVisible();
    await page.context().close();

    const { data } = await getAdmin()
      .from('platform_audit_log')
      .select('reason, metadata')
      .eq('tenant_id', hotel.tenantId)
      .eq('action', 'keep_open_tenant')
      .order('created_at');
    expect(data).toHaveLength(2);
    expect(data?.[0]).toMatchObject({
      reason: 'Virement annonce par la direction',
      metadata: {
        expected_method: 'bank_transfer',
        days: 15,
        previous: { subscription_status: 'frozen', freeze_reason: 'trial_expired' },
      },
    });
    expect(data?.[1]).toMatchObject({
      metadata: {
        expected_method: 'check',
        days: 30,
        previous: { subscription_status: 'trial' },
      },
    });
  });

  test('especes: un numero de recu est propose, un virement garde le sien', async ({
    browser,
  }, info) => {
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      await ligne(page, 'Hotel du Fleuve').getByRole('button', { name: 'Abonnement' }).click();
      const fenetre = page.getByRole('dialog');
      // Jamais paye: rien n'est choisi d'avance, et rien ne passe sans ces choix.
      const reference = fenetre.getByLabel('Référence du reçu');
      const formule = fenetre.getByLabel('Formule', { exact: true });
      const moyen = fenetre.getByLabel('Moyen de paiement');
      await expect(fenetre.getByText('Aucune pour l')).toBeVisible();
      await expect(formule).toHaveText('Choisir');
      await expect(moyen).toHaveText('Choisir');
      await expect(reference).toHaveValue('');
      await capturer(page, info, `abonnement-ouverture-${nom}`);
      await fenetre.getByRole('button', { name: "Vérifier avant d'activer" }).click();
      await expect(fenetre.getByText('Choisissez la formule payée')).toBeVisible();
      await expect(fenetre.getByText('Choisissez le moyen de paiement reçu')).toBeVisible();

      await moyen.click();
      await page.getByRole('option', { name: 'Espèces' }).click();
      await expect(reference).toHaveValue(/^ATTABL-\d{8}-[A-Z0-9]{6}$/);
      await reference.evaluate((champ) => champ.scrollIntoView({ block: 'center' }));
      await expect(reference).toBeInViewport({ ratio: 1 });
      await expect(fenetre.getByText(/^6 à 40 caractères/)).toHaveCount(0);
      await capturer(page, info, `numero-recu-${nom}`);
      const annuler = fenetre.getByRole('button', { name: 'Annuler' });
      await annuler.scrollIntoViewIfNeeded();
      const verifier = fenetre.getByRole('button', { name: "Vérifier avant d'activer" });
      expect(await ecart(annuler, verifier), 'boutons separes').toBeGreaterThanOrEqual(8);
      await capturer(page, info, `abonnement-boutons-${nom}`);
      await moyen.click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await expect(reference).toHaveValue('');
      await page.context().close();
    }
  });

  test('client deja payant: sa formule est proposee, un changement est annonce', async ({
    browser,
  }, info) => {
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      await ligne(page, 'Le Baobab').getByRole('button', { name: 'Abonnement' }).click();
      const fenetre = page.getByRole('dialog');
      const formule = fenetre.getByLabel('Formule', { exact: true });
      const verifier = fenetre.getByRole('button', { name: "Vérifier avant d'activer" });
      await expect(formule).toHaveText('Pro');
      await formule.click();
      await page.getByRole('option', { name: 'Starter' }).click();
      await fenetre.getByLabel('Montant reçu').fill('79000');
      await fenetre.getByLabel('Moyen de paiement').click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await fenetre.getByLabel('Référence du reçu').fill('VIR-FORMULE-01');
      await verifier.click();
      const change = fenetre.getByText(/La formule change : Pro jusqu'ici, Starter/);
      await change.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(change).toBeInViewport({ ratio: 1 });
      await expect(fenetre.getByText(/Le montant diffère du tarif Starter/)).toBeVisible();
      expect(
        await ecart(
          fenetre.getByRole('button', { name: 'Modifier' }),
          fenetre.getByRole('button', { name: "Confirmer l'activation" }),
        ),
        'boutons separes',
      ).toBeGreaterThanOrEqual(8);
      await capturer(page, info, `formule-changee-${nom}`);

      await fenetre.getByRole('button', { name: 'Modifier' }).click();
      await formule.click();
      await page.getByRole('option', { name: 'Pro' }).click();
      await verifier.click();
      await expect(fenetre.getByText('Pro - 1 mois')).toBeVisible();
      await expect(change).toHaveCount(0);
      await expect(fenetre.getByText(/Le montant diffère/)).toHaveCount(0);
      await page.context().close();
    }
  });

  test('le paiement arrive: abonnement enregistre, le restaurant reste ouvert', async ({
    browser,
  }) => {
    const page = await console_(browser);
    await ligne(page, 'Hotel du Fleuve').getByRole('button', { name: 'Abonnement' }).click();
    const fenetre = page.getByRole('dialog');
    await fenetre.getByLabel('Formule', { exact: true }).click();
    await page.getByRole('option', { name: 'Starter' }).click();
    await fenetre.getByLabel('Moyen de paiement').click();
    await page.getByRole('option', { name: 'Virement' }).click();
    await fenetre.getByLabel('Montant reçu').fill('39000');
    await fenetre.getByLabel('Référence du reçu').fill('VIR-2026-001');
    await fenetre.getByRole('button', { name: "Vérifier avant d'activer" }).click();
    await fenetre.getByRole('button', { name: "Confirmer l'activation" }).click();
    await expect(page.getByText(/Abonnement activé jusqu'au/)).toBeVisible();
    await expect(ligne(page, 'Hotel du Fleuve').getByText(/Payé jusqu'au/)).toBeVisible();
    await expect(
      ligne(page, 'Hotel du Fleuve').getByRole('button', { name: /Garder ouvert/ }),
    ).toHaveCount(0);
    await page.context().close();

    expect(await etat()).toMatchObject({ subscription_status: 'active', is_active: true });
    expect([200, 201]).toContain(await commander());
  });

  test('paye par carte: supprimer arrete la carte, suspendre previent qu elle continue', async ({
    browser,
  }, info) => {
    const db = getAdmin();
    const carte = async (stripe_subscription_id: string | null) => {
      const { error } = await db
        .from('tenants')
        .update({ stripe_subscription_id })
        .eq('slug', 'console-paye');
      expect(error).toBeNull();
    };
    await carte('sub_parcours_console');
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const page = await console_(browser, largeur, sombre);
      for (const [bouton, texte, image] of [
        ['Suspendre', /abonnement par carte continue d'être prélevé/, 'carte-suspendre'],
        ['Supprimer', /abonnement par carte sera arrêté tout de suite/, 'carte-supprimer'],
      ] as const) {
        await ligne(page, 'Le Baobab').getByRole('button', { name: bouton, exact: true }).click();
        await expect(page.getByText(texte)).toBeInViewport({ ratio: 1 });
        // La fenetre tient entre les deux bords de l'ecran.
        const cadre = await page.getByRole('dialog').boundingBox();
        expect(cadre?.x).toBeGreaterThanOrEqual(0);
        expect((cadre?.x ?? 0) + (cadre?.width ?? Infinity)).toBeLessThanOrEqual(largeur);
        await capturer(page, info, `${image}-${nom}`);
        await page.keyboard.press('Escape');
        await expect(page.getByText(texte)).toHaveCount(0);
      }
      // Temoin: sans carte, aucun de ces messages.
      await ligne(page, 'Chez Awa').getByRole('button', { name: 'Supprimer', exact: true }).click();
      await expect(page.getByText('Supprimer ce restaurant ?')).toBeVisible();
      await expect(page.getByText(/abonnement par carte/)).toHaveCount(0);
      await page.context().close();
    }
    await carte(null);
  });

  test('suspendu et gele: la suspension se leve, le restaurant reste ferme et l ecran le dit', async ({
    browser,
  }, info) => {
    const db = getAdmin();
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const { error } = await db
        .from('tenants')
        .update({
          subscription_status: 'frozen',
          freeze_reason: 'mobile_money_unpaid',
          is_active: false,
          suspended_at: dans(-1),
        })
        .eq('slug', 'console-suspendu');
      expect(error).toBeNull();
      const page = await console_(browser, largeur, sombre);
      const l = ligne(page, 'La Terrasse');
      const lever = l.getByRole('button', { name: 'Lever la suspension' });
      await expect(lever).toBeVisible();
      await expect(l.getByRole('button', { name: 'Réactiver' })).toHaveCount(0);
      await l.scrollIntoViewIfNeeded();
      await capturer(page, info, `suspendu-gele-avant-${nom}`);
      await lever.click();
      await expect(page.getByText(/le restaurant reste fermé/)).toBeVisible();
      await expect(lever).toHaveCount(0);
      await capturer(page, info, `suspendu-gele-apres-${nom}`);
      await page.context().close();

      const { data } = await db
        .from('tenants')
        .select('subscription_status, freeze_reason, is_active, suspended_at')
        .eq('slug', 'console-suspendu')
        .single();
      expect(data).toEqual({
        subscription_status: 'frozen',
        freeze_reason: 'mobile_money_unpaid',
        is_active: false,
        suspended_at: null,
      });
    }
  });

  test('echeances: un essai fini se garde ouvert, puis attend son paiement', async ({
    browser,
  }, info) => {
    const db = getAdmin();
    for (const [largeur, sombre, nom] of [
      [375, true, '375-sombre'],
      [1280, false, '1280-clair'],
    ] as const) {
      const remis = await db
        .from('tenants')
        .update({
          subscription_status: 'frozen',
          freeze_reason: 'trial_expired',
          is_active: false,
          trial_ends_at: dans(-2),
        })
        .eq('slug', ECHEANCE)
        .select('id')
        .single();
      expect(remis.error).toBeNull();
      const tenantId = remis.data?.id as string;
      expect(
        (await db.from('subscription_payment_waits').delete().eq('tenant_id', tenantId)).error,
      ).toBeNull();

      const page = await console_(browser, largeur, sombre, 'Échéances');
      const l = page
        .getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: 'Grill du Sahel', exact: true }) });
      const retard = page.getByRole('region', { name: /En retard ou fermés/ });
      await expect(retard.locator(l)).toContainText('Essai terminé');
      await l.scrollIntoViewIfNeeded();
      await capturer(page, info, `echeances-essai-fini-${nom}`);

      // Essai deja fini: le bouton de la ligne dit "Rouvrir" et ouvre "Garder ouvert".
      await l.getByRole('button', { name: 'Rouvrir' }).click();
      const fenetre = page.getByRole('dialog');
      await fenetre.getByLabel('Paiement attendu par').click();
      await page.getByRole('option', { name: 'Virement' }).click();
      await fenetre.getByRole('button', { name: 'Garder ouvert', exact: true }).click();
      await expect(page.getByText(/Restaurant ouvert jusqu'au/)).toBeVisible();

      // Quinze jours devant lui: la ligne passe dans la partie repliee.
      await page.getByRole('button', { name: /Les autres restaurants/ }).click();
      await expect(l).toContainText('paiement attendu le');
      await expect(l).toContainText('Attendu par virement');
      await expect(l.getByRole('button', { name: 'Enregistrer le paiement' })).toBeVisible();
      await l.scrollIntoViewIfNeeded();
      await capturer(page, info, `echeances-paiement-attendu-${nom}`);
      await page.context().close();

      const attente = await db
        .from('subscription_payment_waits')
        .select('expected_method, closed_at')
        .eq('tenant_id', tenantId)
        .single();
      expect(attente.data).toEqual({ expected_method: 'bank_transfer', closed_at: null });
      const apres = await db
        .from('tenants')
        .select('subscription_status, is_active, trial_ends_at')
        .eq('id', tenantId)
        .single();
      expect(apres.data).toMatchObject({ subscription_status: 'trial', is_active: true });
      expect(new Date(apres.data?.trial_ends_at as string).toISOString()).toBe(
        `${dans(15).slice(0, 10)}T23:59:00.000Z`,
      );
    }
  });
});

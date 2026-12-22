/**
 * Batterie stock, cas 29 : le verificateur de nuit (verifier_registre_stock).
 * Chaque anomalie est montree presente (signalee) puis reparee (plus signalee),
 * sur un restaurant isole : un ecart d'un autre restaurant ne doit pas lui etre
 * attribue.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getAdmin, teardownTenantBySlug } from '../../journeys/fixtures/seed';

const SLUG = 'stock-verificateur-nuit';
const SLUG_AUTRE = 'stock-verificateur-nuit-b';
const db = getAdmin();
const DEPUIS = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

let tenantId: string;
let autreId: string;
let categoryId: string;

interface Anomalie {
  tenant_id: string;
  anomalie: 'ecart' | 'vente_non_deduite' | 'annulation_sans_retour';
  objet: string;
  valeur: number;
}

async function verifier(marge = '0 seconds'): Promise<Anomalie[]> {
  const { data, error } = await db.rpc('verifier_registre_stock', {
    p_depuis: DEPUIS,
    p_marge: marge,
  });
  if (error) throw new Error(`verifier_registre_stock: ${error.message}`);
  return (data as Anomalie[]).map((a) => ({ ...a, valeur: Number(a.valeur) }));
}

const pour = (rows: Anomalie[], objet: string) => rows.filter((r) => r.objet === objet);

async function seedTenant(slug: string): Promise<string> {
  await teardownTenantBySlug(slug);
  const { data, error } = await db
    .from('tenants')
    .insert({ slug, name: slug, is_active: true })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed tenant: ${error?.message}`);
  return data.id;
}

async function seedIngredient(tenant: string, stock: number): Promise<string> {
  const { data, error } = await db
    .from('ingredients')
    .insert({
      tenant_id: tenant,
      name: `Ing-${randomUUID().slice(0, 8)}`,
      unit: 'g',
      min_stock_alert: 0,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed ingredient: ${error?.message}`);
  const { error: sErr } = await db.rpc('set_opening_stock', {
    p_tenant_id: tenant,
    p_ingredient_id: data.id,
    p_quantity: stock,
  });
  if (sErr) throw new Error(`set_opening_stock: ${sErr.message}`);
  return data.id;
}

/** Plat avec une fiche (1 g de l'ingredient), creee avant la commande. */
async function seedPlat(ingredient: string): Promise<string> {
  const { data, error } = await db
    .from('menu_items')
    .insert({
      tenant_id: tenantId,
      category_id: categoryId,
      name: `Plat-${randomUUID().slice(0, 8)}`,
      price: 2500,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed plat: ${error?.message}`);
  const { error: rErr } = await db.from('recipes').insert({
    tenant_id: tenantId,
    menu_item_id: data.id,
    ingredient_id: ingredient,
    quantity_needed: 1,
  });
  if (rErr) throw new Error(`seed fiche: ${rErr.message}`);
  return data.id;
}

async function seedCommande(plat: string): Promise<string> {
  const { data, error } = await db
    .from('orders')
    .insert({
      tenant_id: tenantId,
      order_number: `VN-${randomUUID().slice(0, 12)}`,
      status: 'pending',
      subtotal: 2500,
      total: 2500,
      preparation_zone: 'kitchen',
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed commande: ${error?.message}`);
  const { error: iErr } = await db.from('order_items').insert({
    order_id: data.id,
    menu_item_id: plat,
    quantity: 2,
    price_at_order: 2500,
    item_name: 'Plat',
  });
  if (iErr) throw new Error(`seed ligne: ${iErr.message}`);
  return data.id;
}

const destock = (orderId: string) =>
  db.rpc('destock_order', { p_order_id: orderId, p_tenant_id: tenantId });
const restock = (orderId: string) =>
  db.rpc('restock_order', { p_order_id: orderId, p_tenant_id: tenantId });

async function annuler(orderId: string) {
  const { error } = await db
    .from('orders')
    .update({ status: 'cancelled' })
    .eq('id', orderId)
    .eq('tenant_id', tenantId);
  if (error) throw new Error(`annuler: ${error.message}`);
}

beforeAll(async () => {
  tenantId = await seedTenant(SLUG);
  autreId = await seedTenant(SLUG_AUTRE);
  const { data: menu, error: mErr } = await db
    .from('menus')
    .insert({ tenant_id: tenantId, name: 'Menu VN', slug: 'menu-vn' })
    .select('id')
    .single();
  if (mErr || !menu) throw new Error(`seed menu: ${mErr?.message}`);
  const { data: cat, error: cErr } = await db
    .from('categories')
    .insert({ tenant_id: tenantId, menu_id: menu.id, name: 'Plats' })
    .select('id')
    .single();
  if (cErr || !cat) throw new Error(`seed categorie: ${cErr?.message}`);
  categoryId = cat.id;
});

afterAll(async () => {
  await teardownTenantBySlug(SLUG);
  await teardownTenantBySlug(SLUG_AUTRE);
});

describe('verificateur de nuit (cas 29, vraie base)', () => {
  it('vente deduite normalement : aucune anomalie', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const order = await seedCommande(await seedPlat(ing));
    expect((await destock(order)).error).toBeNull();

    const rows = await verifier();
    expect(pour(rows, order)).toEqual([]);
    expect(pour(rows, ing)).toEqual([]);
  });

  it('vente jamais deduite : signalee, puis plus apres la deduction', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const order = await seedCommande(await seedPlat(ing));

    expect(pour(await verifier(), order)).toEqual([
      { tenant_id: tenantId, anomalie: 'vente_non_deduite', objet: order, valeur: 1 },
    ]);

    expect((await destock(order)).error).toBeNull();
    expect(pour(await verifier(), order)).toEqual([]);
  });

  it('commande toute recente : ignoree avec la marge par defaut (deduction en cours)', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const order = await seedCommande(await seedPlat(ing));

    expect(pour(await verifier('0 seconds'), order)).toHaveLength(1);
    expect(pour(await verifier('15 minutes'), order)).toEqual([]);
  });

  it('fiche creee apres la commande : la vente ancienne n est pas fautive', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const { data: plat, error } = await db
      .from('menu_items')
      .insert({ tenant_id: tenantId, category_id: categoryId, name: 'Sans fiche', price: 2500 })
      .select('id')
      .single();
    if (error || !plat) throw new Error(`seed plat: ${error?.message}`);
    const order = await seedCommande(plat.id);
    const { error: rErr } = await db.from('recipes').insert({
      tenant_id: tenantId,
      menu_item_id: plat.id,
      ingredient_id: ing,
      quantity_needed: 1,
    });
    if (rErr) throw new Error(`seed fiche: ${rErr.message}`);

    expect(pour(await verifier(), order)).toEqual([]);
  });

  it('annulation sans remise en stock : signalee, puis plus apres restock_order', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const order = await seedCommande(await seedPlat(ing));
    expect((await destock(order)).error).toBeNull();
    await annuler(order);

    expect(pour(await verifier(), order)).toEqual([
      { tenant_id: tenantId, anomalie: 'annulation_sans_retour', objet: order, valeur: 1 },
    ]);

    expect((await restock(order)).error).toBeNull();
    expect(pour(await verifier(), order)).toEqual([]);
  });

  it('ecart stock / registre : signale avec sa valeur, au bon restaurant', async () => {
    const ing = await seedIngredient(tenantId, 100);
    const autre = await seedIngredient(autreId, 50);
    expect(pour(await verifier(), ing)).toEqual([]);

    // Ecriture hors registre (ce qu'aucun chemin de l'application ne fait).
    const { error } = await db
      .from('ingredients')
      .update({ current_stock: 97.5 })
      .eq('id', ing)
      .eq('tenant_id', tenantId);
    if (error) throw new Error(`ecart: ${error.message}`);

    const rows = await verifier();
    expect(pour(rows, ing)).toEqual([
      { tenant_id: tenantId, anomalie: 'ecart', objet: ing, valeur: -2.5 },
    ]);
    expect(pour(rows, autre)).toEqual([]);
  });
});

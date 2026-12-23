/**
 * Stock battery, lot B (plan: stock-batterie-tests.md, cases 10, 12, 17, 32
 * and finding D7), against a REAL local Postgres (`pnpm test:db`).
 *
 * Values are the hand-computed ones of the plan: omelette = 3 eggs + 0.015 L
 * oil + 2.5 g salt; braised chicken = 400 g chicken + 0.030 L oil (1 336 F).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import fc from 'fast-check';
import { Pool } from 'pg';
import { getAdmin, teardownTenantBySlug } from '../../journeys/fixtures/seed';

const SLUG = 'stock-batterie-lot-b';
const OTHER_SLUG = 'stock-batterie-lot-b-autre';
const db = getAdmin();
const dbUrl = process.env.JOURNEY_DB_URL;
if (!dbUrl) throw new Error('JOURNEY_DB_URL manquant (URL Postgres du banc local)');
const pool = new Pool({ connectionString: dbUrl, max: 20 });
// An idle connection dropped by the server must fail the run, not crash it.
const poolErrors: Error[] = [];
pool.on('error', (err) => poolErrors.push(err));

let tenantId: string;
let otherTenantId: string;
let categoryId: string;

async function seedTenant(slug: string, name: string): Promise<string> {
  const { data, error } = await db
    .from('tenants')
    .insert({
      slug,
      name,
      is_active: true,
      // Stock needs Pro or more: a running trial gives Business.
      subscription_status: 'trial',
      trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed tenant: ${error?.message}`);
  return data.id;
}

async function seedIngredient(unit: string, stock: number, cost: number): Promise<string> {
  const { data, error } = await db
    .from('ingredients')
    .insert({
      tenant_id: tenantId,
      name: `Ing-${randomUUID().slice(0, 8)}`,
      unit,
      min_stock_alert: 0,
      cost_per_unit: cost,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed ingredient: ${error?.message}`);
  const { error: sErr } = await db.rpc('set_opening_stock', {
    p_tenant_id: tenantId,
    p_ingredient_id: data.id,
    p_quantity: stock,
  });
  if (sErr) throw new Error(`set_opening_stock: ${sErr.message}`);
  return data.id;
}

async function seedDish(recipe: Array<[string, number]>): Promise<string> {
  const { data, error } = await db
    .from('menu_items')
    .insert({
      tenant_id: tenantId,
      category_id: categoryId,
      name: `Plat-${randomUUID().slice(0, 8)}`,
      price: 2500,
      is_available: true,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed menu item: ${error?.message}`);
  // Inserted in the given order: the order of the lines is part of case 17.
  for (const [ingredientId, quantity] of recipe) {
    const { error: rErr } = await db.from('recipes').insert({
      tenant_id: tenantId,
      menu_item_id: data.id,
      ingredient_id: ingredientId,
      quantity_needed: quantity,
    });
    if (rErr) throw new Error(`seed recipe: ${rErr.message}`);
  }
  return data.id;
}

async function seedOrder(menuItemId: string, quantity: number): Promise<string> {
  const { data: order, error } = await db
    .from('orders')
    .insert({
      tenant_id: tenantId,
      order_number: `LB-${randomUUID().slice(0, 12)}`,
      status: 'pending',
      subtotal: 2500,
      total: 2500,
      preparation_zone: 'kitchen',
    })
    .select('id')
    .single();
  if (error || !order) throw new Error(`seed order: ${error?.message}`);
  const { error: iErr } = await db.from('order_items').insert({
    order_id: order.id,
    menu_item_id: menuItemId,
    quantity,
    price_at_order: 2500,
    item_name: 'Plat',
  });
  if (iErr) throw new Error(`seed order_item: ${iErr.message}`);
  return order.id;
}

async function stockOf(ingredientId: string): Promise<number> {
  const { data, error } = await db
    .from('ingredients')
    .select('current_stock')
    .eq('id', ingredientId)
    .single();
  if (error || !data) throw new Error(`read stock: ${error?.message}`);
  return Number(data.current_stock);
}

async function kitchenRef(orderId: string): Promise<string> {
  const { data, error } = await db.from('orders').select('kitchen_id').eq('id', orderId).single();
  if (error || !data) throw new Error(`read kitchen_id: ${error?.message}`);
  return data.kitchen_id as string;
}

async function movements(orderId: string) {
  const { data, error } = await db
    .from('stock_movements')
    .select('ingredient_id, movement_type, quantity, reason_code')
    .eq('tenant_id', tenantId)
    .eq('reference_id', await kitchenRef(orderId));
  if (error) throw new Error(`read movements: ${error.message}`);
  return (data ?? []).map((m) => ({ ...m, quantity: Number(m.quantity) }));
}

async function setStatus(orderId: string, status: string, served: boolean) {
  const { error } = await db
    .from('orders')
    .update({ status, served_at: served ? new Date().toISOString() : null })
    .eq('id', orderId)
    .eq('tenant_id', tenantId);
  if (error) throw new Error(`set status: ${error.message}`);
}

/** N orders, alternating the given dishes, in two SQL statements. */
async function bulkOrders(dishes: string[], n: number): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO public.orders (tenant_id, order_number, status, subtotal, total, preparation_zone)
     SELECT $1, 'LB-' || gen_random_uuid(), 'pending', 2500, 2500, 'kitchen'
       FROM generate_series(1, $2)
     RETURNING id`,
    [tenantId, n],
  );
  const ids = rows.map((r) => r.id);
  await pool.query(
    `INSERT INTO public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name)
     SELECT o.id, ($2::uuid[])[1 + (o.ord % array_length($2::uuid[], 1))], 1, 2500, 'Plat'
       FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, ord)`,
    [ids, dishes],
  );
  return ids;
}

const destockSql = (orderId: string) => () =>
  pool.query('SELECT public.destock_order($1, $2)', [orderId, tenantId]);

/** Runs every job at once over the 20-connection pool; returns the SQLSTATEs. */
async function inParallel(jobs: Array<() => Promise<unknown>>): Promise<string[]> {
  const settled = await Promise.allSettled(jobs.map((job) => job()));
  return settled
    .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    .map((r) => String((r.reason as { code?: string }).code ?? r.reason));
}

const destock = (orderId: string) =>
  db.rpc('destock_order', { p_order_id: orderId, p_tenant_id: tenantId });
const restock = (orderId: string) =>
  db.rpc('restock_order', { p_order_id: orderId, p_tenant_id: tenantId });

beforeAll(async () => {
  await teardownTenantBySlug(SLUG);
  await teardownTenantBySlug(OTHER_SLUG);
  tenantId = await seedTenant(SLUG, 'Batterie lot B');
  otherTenantId = await seedTenant(OTHER_SLUG, 'Batterie lot B (autre)');

  const { data: menu, error: mErr } = await db
    .from('menus')
    .insert({ tenant_id: tenantId, name: 'Menu LB', slug: 'menu-lb' })
    .select('id')
    .single();
  if (mErr || !menu) throw new Error(`seed menu: ${mErr?.message}`);
  const { data: category, error: cErr } = await db
    .from('categories')
    .insert({ tenant_id: tenantId, menu_id: menu.id, name: 'Plats' })
    .select('id')
    .single();
  if (cErr || !category) throw new Error(`seed category: ${cErr?.message}`);
  categoryId = category.id;
});

afterAll(async () => {
  await pool.end();
  expect(poolErrors).toEqual([]);
  await teardownTenantBySlug(SLUG);
  await teardownTenantBySlug(OTHER_SLUG);
});

describe('stock battery, lot B (real Postgres)', () => {
  it('case 10: cancelled BEFORE service, every gram comes back', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const oil = await seedIngredient('L', 3, 1200);
    const dish = await seedDish([
      [chicken, 400],
      [oil, 0.03],
    ]);
    const order = await seedOrder(dish, 2);
    await destock(order);
    await setStatus(order, 'cancelled', false);
    await restock(order);

    expect(await stockOf(chicken)).toBe(8000);
    expect(await stockOf(oil)).toBe(3);
    const sum = (await movements(order)).reduce((s, m) => s + m.quantity, 0);
    expect(sum).toBeCloseTo(0, 6);
  });

  it('case 12 (D3): cancelled AFTER service, nothing returns to stock and the loss is recorded once', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const oil = await seedIngredient('L', 3, 1200);
    const dish = await seedDish([
      [chicken, 400],
      [oil, 0.03],
    ]);
    const order = await seedOrder(dish, 1);
    await destock(order);
    await setStatus(order, 'cancelled', true);
    await restock(order);
    await restock(order); // a second tap or a replay changes nothing

    // The dish was eaten: the food is gone either way.
    expect(await stockOf(chicken)).toBe(7600);
    expect(await stockOf(oil)).toBeCloseTo(2.97, 6);

    // The ledger says WHY it is gone: one prep_waste loss per ingredient,
    // worth 400 g x 3.25 + 0.030 L x 1 200 = 1 336 F.
    const losses = (await movements(order)).filter((m) => m.movement_type === 'loss');
    expect(losses.map((m) => m.reason_code)).toEqual(['prep_waste', 'prep_waste']);
    const byIngredient = new Map(losses.map((m) => [m.ingredient_id, m.quantity]));
    expect(byIngredient.get(chicken)).toBe(-400);
    expect(byIngredient.get(oil)).toBeCloseTo(-0.03, 6);
    const { data: costs, error: cErr } = await db
      .from('ingredients')
      .select('id, cost_per_unit')
      .in('id', [chicken, oil]);
    if (cErr || !costs) throw new Error(`read costs: ${cErr?.message}`);
    const cost = new Map(costs.map((c) => [c.id, Number(c.cost_per_unit)]));
    const value = losses.reduce((v, m) => v - m.quantity * (cost.get(m.ingredient_id) ?? 0), 0);
    expect(value).toBeCloseTo(1336, 2);
  });

  it('case 12, lines served one by one: only the served line is a loss, the rest comes back', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const dish = await seedDish([[chicken, 400]]);
    const order = await seedOrder(dish, 1);
    // A second line of the same dish, never served.
    const { error: iErr } = await db.from('order_items').insert({
      order_id: order,
      menu_item_id: dish,
      quantity: 1,
      price_at_order: 2500,
      item_name: 'Plat',
    });
    if (iErr) throw new Error(`seed second line: ${iErr.message}`);
    await destock(order);
    expect(await stockOf(chicken)).toBe(7200);

    const { data: lines } = await db
      .from('order_items')
      .select('id')
      .eq('order_id', order)
      .order('created_at')
      .limit(1);
    const { error: sErr } = await db
      .from('order_items')
      .update({ item_status: 'served' })
      .eq('id', lines?.[0]?.id ?? '');
    if (sErr) throw new Error(`serve line: ${sErr.message}`);
    await setStatus(order, 'cancelled', false);
    await restock(order);

    expect(await stockOf(chicken)).toBe(7600);
    const losses = (await movements(order)).filter((m) => m.movement_type === 'loss');
    expect(losses.map((m) => m.quantity)).toEqual([-400]);
  });

  // F5 (lot "annulation d'une seule ligne", migration 20261223170000): the
  // served share comes from the ledger, what each line really consumed at the
  // sale, not from the recipe as it is at cancellation time.
  async function twoLinesOneServed(recipe: Array<[string, number]>) {
    const dish = await seedDish(recipe);
    const order = await seedOrder(dish, 1);
    const { error: iErr } = await db.from('order_items').insert({
      order_id: order,
      menu_item_id: dish,
      quantity: 1,
      price_at_order: 2500,
      item_name: 'Plat',
    });
    if (iErr) throw new Error(`seed second line: ${iErr.message}`);
    await destock(order);
    const { data: lines } = await db
      .from('order_items')
      .select('id')
      .eq('order_id', order)
      .order('created_at')
      .limit(1);
    const servedLine = lines?.[0]?.id ?? '';
    const { error: sErr } = await db
      .from('order_items')
      .update({ item_status: 'served' })
      .eq('id', servedLine);
    if (sErr) throw new Error(`serve line: ${sErr.message}`);
    return { dish, order, servedLine };
  }

  it('F5: every sale movement carries its order line', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const { order, servedLine } = await twoLinesOneServed([[chicken, 400]]);
    const { data, error } = await db
      .from('stock_movements')
      .select('order_item_id, quantity')
      .eq('tenant_id', tenantId)
      .eq('reference_id', await kitchenRef(order))
      .eq('movement_type', 'order_destock');
    expect(error).toBeNull();
    expect(data).toHaveLength(2);
    expect(data?.every((m) => m.order_item_id)).toBe(true);
    expect(data?.some((m) => m.order_item_id === servedLine)).toBe(true);
  });

  it('F5: a recipe lowered after the sale does not bring back what was eaten', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const { dish, order } = await twoLinesOneServed([[chicken, 400]]);
    expect(await stockOf(chicken)).toBe(7200);
    const { error: rErr } = await db
      .from('recipes')
      .update({ quantity_needed: 100 })
      .eq('menu_item_id', dish)
      .eq('tenant_id', tenantId);
    if (rErr) throw new Error(`lower recipe: ${rErr.message}`);

    await setStatus(order, 'cancelled', false);
    await restock(order);

    expect(await stockOf(chicken)).toBe(7600);
    const losses = (await movements(order)).filter((m) => m.movement_type === 'loss');
    expect(losses.map((m) => m.quantity)).toEqual([-400]);
  });

  it('F5: an ingredient removed from the recipe after the sale is still a loss for the served line', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const rice = await seedIngredient('g', 5000, 1);
    const { dish, order } = await twoLinesOneServed([
      [chicken, 400],
      [rice, 150],
    ]);
    const { error: dErr } = await db
      .from('recipes')
      .delete()
      .eq('menu_item_id', dish)
      .eq('ingredient_id', rice)
      .eq('tenant_id', tenantId);
    if (dErr) throw new Error(`remove ingredient: ${dErr.message}`);

    await setStatus(order, 'cancelled', false);
    await restock(order);

    expect(await stockOf(rice)).toBe(4850);
    expect(await stockOf(chicken)).toBe(7600);
  });

  it('F5: an order sold before the migration (sale movements without a line) keeps the recipe calculation', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const dish = await seedDish([[chicken, 400]]);
    const order = await seedOrder(dish, 1);
    const { error: iErr } = await db.from('order_items').insert({
      order_id: order,
      menu_item_id: dish,
      quantity: 1,
      price_at_order: 2500,
      item_name: 'Plat',
    });
    if (iErr) throw new Error(`seed second line: ${iErr.message}`);
    // A sale recorded before 20261223170000: same movements, no order line.
    const ref = await kitchenRef(order);
    await pool.query(
      `WITH m AS (
         INSERT INTO public.stock_movements (tenant_id, ingredient_id, movement_type, quantity, reference_id)
         VALUES ($1, $2, 'order_destock', -400, $3), ($1, $2, 'order_destock', -400, $3)
         RETURNING quantity)
       UPDATE public.ingredients SET current_stock = current_stock + (SELECT SUM(quantity) FROM m)
        WHERE id = $2 AND tenant_id = $1`,
      [tenantId, chicken, ref],
    );
    expect(await stockOf(chicken)).toBe(7200);
    const { data: lines } = await db
      .from('order_items')
      .select('id')
      .eq('order_id', order)
      .order('created_at')
      .limit(1);
    await db
      .from('order_items')
      .update({ item_status: 'served' })
      .eq('id', lines?.[0]?.id ?? '');
    // The recipe changes before the cancellation: the old calculation reads it.
    await db
      .from('recipes')
      .update({ quantity_needed: 100 })
      .eq('menu_item_id', dish)
      .eq('tenant_id', tenantId);

    await setStatus(order, 'cancelled', false);
    const { error } = await restock(order);
    expect(error).toBeNull();

    const losses = (await movements(order)).filter((m) => m.movement_type === 'loss');
    expect(losses.map((m) => m.quantity)).toEqual([-100]);
    expect(await stockOf(chicken)).toBe(7900);
  });

  it('case 12 at the end of a trial (M1): the loss is still recorded, nothing is refused', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const dish = await seedDish([[chicken, 400]]);
    const order = await seedOrder(dish, 1);
    await destock(order);
    // The trial ends between the sale and the cancellation (plan = starter).
    const { error: tErr } = await db
      .from('tenants')
      .update({
        subscription_status: 'trial',
        trial_ends_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .eq('id', tenantId);
    if (tErr) throw new Error(`end trial: ${tErr.message}`);
    try {
      await setStatus(order, 'cancelled', true);
      const { error } = await restock(order);
      expect(error).toBeNull();
      expect(await stockOf(chicken)).toBe(7600);
      expect(
        (await movements(order)).filter((m) => m.movement_type === 'loss').map((m) => m.quantity),
      ).toEqual([-400]);
    } finally {
      await db
        .from('tenants')
        .update({ trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString() })
        .eq('id', tenantId);
    }
  });

  it('LOW-1: outside restock_order, a "served dish" loss is refused at the end of a trial', async () => {
    const chicken = await seedIngredient('g', 8000, 3.25);
    const dish = await seedDish([[chicken, 400]]);
    const order = await seedOrder(dish, 1);
    await destock(order);
    await setStatus(order, 'served', true);
    const ref = await kitchenRef(order);
    const { error: tErr } = await db
      .from('tenants')
      .update({
        subscription_status: 'trial',
        trial_ends_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .eq('id', tenantId);
    if (tErr) throw new Error(`end trial: ${tErr.message}`);
    try {
      // Same row shape restock_order writes, but from another path.
      await expect(
        pool.query(
          `INSERT INTO public.stock_movements
             (tenant_id, ingredient_id, movement_type, quantity, reference_id, reason_code)
           VALUES ($1, $2, 'loss', -1, $3, 'prep_waste')`,
          [tenantId, chicken, ref],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      expect(await stockOf(chicken)).toBe(7600);
    } finally {
      await db
        .from('tenants')
        .update({ trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString() })
        .eq('id', tenantId);
    }
  });

  // Cases 17 and 33 (D2) run on REAL parallel connections (20, like the
  // 12/12 study: 95 % of sales lost to 40P01 before the fix), straight to
  // Postgres: PostgREST would queue the calls on its own small pool.
  it('case 17 (D2): 400 crossed sales on 20 connections, no deadlock, no sale lost', async () => {
    const N = 400;
    const egg = await seedIngredient('pièce', 3 * N, 100);
    const oil = await seedIngredient('L', 0.015 * N, 1200);
    const omelette = await seedDish([
      [egg, 3],
      [oil, 0.015],
    ]);
    const omeletteBis = await seedDish([
      [oil, 0.015],
      [egg, 3],
    ]);
    const orders = await bulkOrders([omelette, omeletteBis], N);
    const failures = await inParallel(orders.map((o) => destockSql(o)));

    expect(failures).toEqual([]);
    expect(await stockOf(egg)).toBe(0);
    expect(await stockOf(oil)).toBeCloseTo(0, 6);
  }, 120_000);

  it('case 33 (D2): stock counts committed during sales, no deadlock, every sale kept', async () => {
    const N = 120;
    const ROUNDS = 5;
    const egg = await seedIngredient('pièce', 3 * N * ROUNDS + 100, 100);
    const oil = await seedIngredient('L', 0.015 * N * ROUNDS + 10, 1200);
    const omelette = await seedDish([
      [egg, 3],
      [oil, 0.015],
    ]);
    const omeletteBis = await seedDish([
      [oil, 0.015],
      [egg, 3],
    ]);
    const failures: string[] = [];
    let expectedEgg = 3 * N * ROUNDS + 100;
    let expectedOil = 0.015 * N * ROUNDS + 10;
    for (let round = 0; round < ROUNDS; round += 1) {
      const { data: countId, error: oErr } = await db.rpc('open_stock_count', {
        p_tenant_id: tenantId,
        p_ingredient_ids: [egg, oil],
      });
      if (oErr || !countId) throw new Error(`open count: ${oErr?.message}`);
      const { error: sErr } = await db.rpc('save_stock_count_lines', {
        p_tenant_id: tenantId,
        p_count_id: countId,
        p_lines: [
          { ingredient_id: egg, counted_qty: expectedEgg - 2 },
          { ingredient_id: oil, counted_qty: expectedOil - 0.1 },
        ],
      });
      if (sErr) throw new Error(`save count: ${sErr.message}`);
      const orders = await bulkOrders([omelette, omeletteBis], N);
      const jobs: Array<() => Promise<unknown>> = orders.map((o) => destockSql(o));
      // inParallel starts every job at once: the count runs ALONGSIDE the
      // 120 sales, not after them.
      // Through the API (service_role): the function checks who commits.
      jobs.splice(N / 2, 0, async () => {
        const { error } = await db.rpc('commit_stock_count', {
          p_tenant_id: tenantId,
          p_count_id: countId,
        });
        if (error) throw error;
      });
      failures.push(...(await inParallel(jobs)));
      // The gap (-2 eggs, -0.1 L) applies on top of every sale, whatever the
      // interleaving.
      expectedEgg -= 3 * N + 2;
      expectedOil -= 0.015 * N + 0.1;
    }

    expect(failures).toEqual([]);
    expect(await stockOf(egg)).toBe(expectedEgg);
    expect(await stockOf(oil)).toBeCloseTo(expectedOil, 6);
  }, 120_000);

  it('case 32: changing a recipe never rewrites a past sale', async () => {
    const egg = await seedIngredient('pièce', 60, 100);
    const dish = await seedDish([[egg, 3]]);
    const first = await seedOrder(dish, 1);
    await destock(first);

    const { error } = await db
      .from('recipes')
      .update({ quantity_needed: 4 })
      .eq('tenant_id', tenantId)
      .eq('menu_item_id', dish)
      .eq('ingredient_id', egg);
    if (error) throw new Error(`update recipe: ${error.message}`);
    const second = await seedOrder(dish, 1);
    await destock(second);

    expect(await stockOf(egg)).toBe(53);
    expect((await movements(first)).map((m) => m.quantity)).toEqual([-3]);
    expect((await movements(second)).map((m) => m.quantity)).toEqual([-4]);
  });

  it('D7: another restaurant s movement never blocks this restaurant s sale', async () => {
    const egg = await seedIngredient('pièce', 60, 100);
    const dish = await seedDish([[egg, 3]]);
    const order = await seedOrder(dish, 1);

    // A row of ANOTHER restaurant carrying the same reference (forged or
    // colliding): the "already destocked" check must ignore it.
    const { data: foreignIng, error: fErr } = await db
      .from('ingredients')
      .insert({ tenant_id: otherTenantId, name: 'Oeuf autre', unit: 'pièce', min_stock_alert: 0 })
      .select('id')
      .single();
    if (fErr || !foreignIng) throw new Error(`seed foreign ingredient: ${fErr?.message}`);
    const { error: mErr } = await db.from('stock_movements').insert({
      tenant_id: otherTenantId,
      ingredient_id: foreignIng.id,
      movement_type: 'order_destock',
      quantity: -1,
      reference_id: await kitchenRef(order),
    });
    if (mErr) throw new Error(`seed foreign movement: ${mErr.message}`);

    await destock(order);
    expect(await stockOf(egg)).toBe(57);
  });
});

describe('stock battery, lot B: properties (real Postgres)', () => {
  type Op = { kind: 'sale' | 'cancelBefore' | 'cancelServed'; dish: 0 | 1; qty: number };
  const op = fc.record({
    kind: fc.constantFrom<Op['kind']>('sale', 'sale', 'cancelBefore', 'cancelServed'),
    dish: fc.constantFrom<0 | 1>(0, 1),
    qty: fc.integer({ min: 1, max: 3 }),
  });

  async function ledgerSum(ingredientId: string): Promise<number> {
    const { rows } = await pool.query<{ s: string }>(
      'SELECT COALESCE(SUM(quantity), 0) AS s FROM public.stock_movements WHERE tenant_id = $1 AND ingredient_id = $2',
      [tenantId, ingredientId],
    );
    return Number(rows[0]?.s ?? 0);
  }

  it('any sequence of sales and cancellations: stock = hand model, ledger sum = stock', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(op, { minLength: 1, maxLength: 10 }), async (ops) => {
        const egg = await seedIngredient('pièce', 1000, 100);
        const oil = await seedIngredient('L', 50, 1200);
        const dishes = [
          await seedDish([
            [egg, 3],
            [oil, 0.015],
          ]),
          await seedDish([
            [oil, 0.03],
            [egg, 2],
          ]),
        ];
        const need = [
          { egg: 3, oil: 0.015 },
          { egg: 2, oil: 0.03 },
        ];
        let modelEgg = 1000;
        let modelOil = 50;
        const open: Array<{ order: string; dish: 0 | 1; qty: number }> = [];

        for (const o of ops) {
          if (o.kind === 'sale') {
            const order = await seedOrder(dishes[o.dish], o.qty);
            await destock(order);
            modelEgg -= need[o.dish].egg * o.qty;
            modelOil -= need[o.dish].oil * o.qty;
            open.push({ order, dish: o.dish, qty: o.qty });
          } else {
            const last = open.pop();
            if (!last) continue;
            const served = o.kind === 'cancelServed';
            await setStatus(last.order, 'cancelled', served);
            await restock(last.order);
            await restock(last.order); // a replay never counts twice
            if (!served) {
              modelEgg += need[last.dish].egg * last.qty;
              modelOil += need[last.dish].oil * last.qty;
            }
          }
        }

        expect(await stockOf(egg)).toBeCloseTo(modelEgg, 3);
        expect(await stockOf(oil)).toBeCloseTo(modelOil, 3);
        expect(await ledgerSum(egg)).toBeCloseTo(await stockOf(egg), 3);
        expect(await ledgerSum(oil)).toBeCloseTo(await stockOf(oil), 3);
      }),
      { numRuns: 25 },
    );
  }, 180_000);
});

/**
 * Lot B fix (Opus panel, 20/12). F1: a sale must not deadlock with a foreign
 * key check on its ingredients (saving a recipe, opening a stock count). The
 * interleaving is forced, so the old FOR UPDATE lock fails every time.
 * F2: two sales that hide dishes must not cross on `menu_items`.
 */
describe('stock battery, lot B fix: lock compatibility (real Postgres)', () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function twoIngredientsLowHigh(): Promise<[string, string]> {
    const a = await seedIngredient('pièce', 100, 100);
    const b = await seedIngredient('pièce', 100, 100);
    return a < b ? [a, b] : [b, a];
  }

  /**
   * A transaction takes a KEY SHARE on `high`, the stock job starts, then the
   * same transaction takes a KEY SHARE on `low`. Returns every SQLSTATE raised.
   */
  async function jobAgainstKeyShare(
    insertFor: (ingredientId: string, client: import('pg').PoolClient) => Promise<unknown>,
    low: string,
    high: string,
    job: () => Promise<unknown>,
  ): Promise<string[]> {
    const client = await pool.connect();
    const codes: string[] = [];
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout = '15s'");
      await insertFor(high, client);
      const sale = job().catch((e: { code?: string }) => {
        codes.push(String(e.code));
      });
      await sleep(400);
      await insertFor(low, client).catch((e: { code?: string }) => {
        codes.push(String(e.code));
      });
      await sale;
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
    return codes;
  }

  it('F1: a sale while a recipe is being saved (FK on recipes) never deadlocks', async () => {
    const [low, high] = await twoIngredientsLowHigh();
    const dish = await seedDish([
      [low, 1],
      [high, 1],
    ]);
    const other = await seedDish([]);
    const order = await seedOrder(dish, 1);

    const codes = await jobAgainstKeyShare(
      (ingredientId, client) =>
        client.query(
          `INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
           VALUES ($1, $2, $3, 1)`,
          [tenantId, other, ingredientId],
        ),
      low,
      high,
      destockSql(order),
    );

    expect(codes).toEqual([]);
    expect(await stockOf(low)).toBe(99);
    expect(await stockOf(high)).toBe(99);
  }, 60_000);

  it('F1: a sale while a stock count is being opened (FK on count lines) never deadlocks', async () => {
    const [low, high] = await twoIngredientsLowHigh();
    const dish = await seedDish([
      [low, 1],
      [high, 1],
    ]);
    const order = await seedOrder(dish, 1);
    let countId = '';

    const codes = await jobAgainstKeyShare(
      async (ingredientId, client) => {
        if (!countId) {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO public.stock_counts (tenant_id, status) VALUES ($1, 'open') RETURNING id`,
            [tenantId],
          );
          countId = rows[0].id;
        }
        return client.query(
          `INSERT INTO public.stock_count_lines (tenant_id, count_id, ingredient_id, theoretical_qty)
           VALUES ($1, $2, $3, 0)`,
          [tenantId, countId, ingredientId],
        );
      },
      low,
      high,
      destockSql(order),
    );

    expect(codes).toEqual([]);
    expect(await stockOf(low)).toBe(99);
    expect(await stockOf(high)).toBe(99);
  }, 60_000);

  it('a cancellation while a recipe is being saved (FK on recipes) never deadlocks', async () => {
    const [low, high] = await twoIngredientsLowHigh();
    const dish = await seedDish([
      [low, 1],
      [high, 1],
    ]);
    const other = await seedDish([]);
    const order = await seedOrder(dish, 1);
    await destock(order);
    await setStatus(order, 'cancelled', false);

    const codes = await jobAgainstKeyShare(
      (ingredientId, client) =>
        client.query(
          `INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
           VALUES ($1, $2, $3, 1)`,
          [tenantId, other, ingredientId],
        ),
      low,
      high,
      () => pool.query('SELECT public.restock_order($1, $2)', [order, tenantId]),
    );

    expect(codes).toEqual([]);
    expect(await stockOf(low)).toBe(100);
    expect(await stockOf(high)).toBe(100);
  }, 60_000);

  it('F2: two sales hiding crossed dishes never deadlock on menu_items', async () => {
    const lost: string[] = [];
    for (let round = 0; round < 25; round++) {
      const ids = [
        await seedIngredient('pièce', 1, 100),
        await seedIngredient('pièce', 1, 100),
        await seedIngredient('pièce', 1, 100),
        await seedIngredient('pièce', 1, 100),
      ].sort();
      const [i1, i2, i3, i4] = ids;
      // Dishes that get hidden: M1 uses i1 and i4, M2 uses i2 and i3.
      await seedDish([
        [i1, 1],
        [i4, 1],
      ]);
      await seedDish([
        [i2, 1],
        [i3, 1],
      ]);
      // Sale 1 empties i1 then i2 (M1 then M2), sale 2 empties i3 then i4 (M2 then M1).
      const sold1 = await seedDish([
        [i1, 1],
        [i2, 1],
      ]);
      const sold2 = await seedDish([
        [i3, 1],
        [i4, 1],
      ]);
      const o1 = await seedOrder(sold1, 1);
      const o2 = await seedOrder(sold2, 1);
      lost.push(...(await inParallel([destockSql(o1), destockSql(o2)])));
    }
    expect(lost).toEqual([]);
  }, 180_000);
});

/**
 * Lot B fix, second panel (20/12): a stock count closing during a recipe save,
 * a loss crossing zero during a sale on dishes they share, and the quantities
 * of a mixed order.
 */
describe('stock battery, lot B fix: second panel (real Postgres)', () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const recipeKeyShare =
    (dishId: string) => (ingredientId: string, client: import('pg').PoolClient) =>
      client.query(
        `INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
         VALUES ($1, $2, $3, 1)`,
        [tenantId, dishId, ingredientId],
      );

  it('closing a stock count while a recipe is being saved never deadlocks', async () => {
    const a = await seedIngredient('pièce', 100, 100);
    const b = await seedIngredient('pièce', 100, 100);
    const [low, high] = a < b ? [a, b] : [b, a];
    const other = await seedDish([]);
    const { data: countId, error: openErr } = await db.rpc('open_stock_count', {
      p_tenant_id: tenantId,
      p_reference: `LB-${Date.now()}`,
      p_created_by: null,
      p_ingredient_ids: [low, high],
    });
    if (openErr) throw new Error(`open_stock_count: ${openErr.message}`);
    const { error: saveErr } = await db.rpc('save_stock_count_lines', {
      p_tenant_id: tenantId,
      p_count_id: countId as string,
      p_lines: [
        { ingredient_id: low, counted_qty: 90 },
        { ingredient_id: high, counted_qty: 80 },
      ],
    });
    if (saveErr) throw new Error(`save_stock_count_lines: ${saveErr.message}`);

    const client = await pool.connect();
    const codes: string[] = [];
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout = '15s'");
      await recipeKeyShare(other)(high, client);
      // Through the API as service_role: commit_stock_count checks the caller.
      const commit = db
        .rpc('commit_stock_count', {
          p_tenant_id: tenantId,
          p_count_id: countId as string,
          p_committed_by: null,
        })
        .then(({ error }) => {
          if (error) codes.push(String(error.code));
        });
      await sleep(400);
      await recipeKeyShare(other)(low, client).catch((e: { code?: string }) => {
        codes.push(String(e.code));
      });
      await client.query('ROLLBACK');
      await commit;
    } finally {
      client.release();
    }

    expect(codes).toEqual([]);
    expect(await stockOf(low)).toBe(90);
    expect(await stockOf(high)).toBe(80);
  }, 60_000);

  it('M1: a loss crossing zero during a sale, on two shared dishes, never deadlocks', async () => {
    const b = await seedIngredient('pièce', 1, 100);
    const c = await seedIngredient('pièce', 1, 100);
    // Rows stored as LARGE, MID, SMALL: the query-plan order of the loss is
    // the opposite of the id order of the sale. LARGE and SMALL use B and C,
    // MID only C, so only the loss wants it.
    const [small, large] = [randomUUID(), randomUUID()].sort();
    const mid = randomUUID();
    for (const [id, ings] of [
      [large, [b, c]],
      [mid, [c]],
      [small, [b, c]],
    ] as const) {
      await pool.query(
        `INSERT INTO public.menu_items (id, tenant_id, category_id, name, price, is_available)
         VALUES ($1, $2, $3, $4, 2500, true)`,
        [id, tenantId, categoryId, `Plat-${id.slice(0, 8)}`],
      );
      for (const ing of ings) {
        await pool.query(
          `INSERT INTO public.recipes (tenant_id, menu_item_id, ingredient_id, quantity_needed)
           VALUES ($1, $2, $3, 1)`,
          [tenantId, id, ing],
        );
      }
    }
    const sold = await seedDish([[b, 1]]);
    const order = await seedOrder(sold, 1);

    const codes: string[] = [];
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM public.menu_items WHERE id = $1 FOR SHARE', [mid]);
      // The loss takes C, then its dishes in its own order and stops on MID.
      const loss = db
        .rpc('record_loss_tx', {
          p_tenant_id: tenantId,
          p_ingredient_id: c,
          p_quantity: 1,
          p_reason_code: 'spillage',
        })
        .then(({ error }) => {
          if (error) codes.push(String(error.code));
        });
      await sleep(400);
      // The sale takes B, then its dishes by id.
      const sale = destockSql(order)().catch((e: { code?: string }) => {
        codes.push(String(e.code));
      });
      await sleep(400);
      await holder.query('ROLLBACK');
      await Promise.all([loss, sale]);
    } finally {
      holder.release();
    }

    expect(codes).toEqual([]);
    expect(await stockOf(b)).toBe(0);
    expect(await stockOf(c)).toBe(0);
    // All three dishes ran out of an ingredient: hidden by the stock.
    const { data: shown, error: readErr } = await db
      .from('menu_items')
      .select('id')
      .eq('tenant_id', tenantId)
      .in('id', [small, mid, large])
      .eq('is_available', true);
    if (readErr) throw new Error(`read dishes: ${readErr.message}`);
    expect(shown).toEqual([]);
  }, 60_000);

  it('L5: a delivery cannot put back on the menu a dish whose other ingredient runs out at the same time', async () => {
    const x = await seedIngredient('pièce', 1, 100);
    const y = await seedIngredient('pièce', 1, 100);
    const dish = await seedDish([
      [x, 1],
      [y, 1],
    ]);
    // X runs out first: the dish is hidden by the stock.
    const { error: lossErr } = await db.rpc('record_loss_tx', {
      p_tenant_id: tenantId,
      p_ingredient_id: x,
      p_quantity: 1,
      p_reason_code: 'spillage',
    });
    if (lossErr) throw new Error(`record_loss_tx: ${lossErr.message}`);

    const codes: string[] = [];
    const t2 = await pool.connect();
    try {
      // T2: Y runs out, not committed yet.
      await t2.query('BEGIN');
      await t2.query(
        'SELECT set_config(\'request.jwt.claims\', \'{"role":"service_role"}\', true)',
      );
      await t2.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
      await t2.query(`SELECT public.record_loss_tx($1, $2, 1, 'spillage')`, [tenantId, y]);
      // T1: a delivery of X, which would put the dish back.
      const delivery = db
        .rpc('adjust_ingredient_stock_tx', {
          p_tenant_id: tenantId,
          p_ingredient_id: x,
          p_delta: 5,
          p_movement_type: 'manual_add',
        })
        .then(({ error }) => {
          if (error) codes.push(String(error.code));
        });
      await sleep(400);
      await t2.query('COMMIT');
      await delivery;
    } finally {
      t2.release();
    }

    expect(codes).toEqual([]);
    const { data, error } = await db
      .from('menu_items')
      .select('is_available')
      .eq('id', dish)
      .eq('tenant_id', tenantId)
      .single();
    if (error || !data) throw new Error(`read dish: ${error?.message}`);
    expect(data.is_available).toBe(false);
  }, 60_000);

  it('a mixed order deducts each ingredient once per line, and a second call changes nothing', async () => {
    const flour = await seedIngredient('g', 10000, 1);
    const cheese = await seedIngredient('g', 5000, 2);
    const pizza = await seedDish([
      [flour, 250],
      [cheese, 100],
    ]);
    const bread = await seedDish([[flour, 400]]);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO public.orders (tenant_id, order_number, status, subtotal, total, preparation_zone)
       VALUES ($1, 'LB-' || gen_random_uuid(), 'pending', 2500, 2500, 'kitchen') RETURNING id`,
      [tenantId],
    );
    const order = rows[0].id;
    // Pizza twice on two lines, bread on a third: flour 2*250 + 3*250 + 400.
    await pool.query(
      `INSERT INTO public.order_items (order_id, menu_item_id, quantity, price_at_order, item_name)
       VALUES ($1, $2, 2, 2500, 'Pizza'), ($1, $2, 3, 2500, 'Pizza'), ($1, $3, 1, 2500, 'Pain')`,
      [order, pizza, bread],
    );

    await destock(order);
    expect(await stockOf(flour)).toBe(10000 - 1650);
    expect(await stockOf(cheese)).toBe(5000 - 500);
    const first = await movements(order);
    expect(first.filter((m) => m.movement_type === 'order_destock')).toHaveLength(5);

    await destock(order);
    expect(await stockOf(flour)).toBe(8350);
    expect(await stockOf(cheese)).toBe(4500);
    expect(await movements(order)).toHaveLength(first.length);
  });
});

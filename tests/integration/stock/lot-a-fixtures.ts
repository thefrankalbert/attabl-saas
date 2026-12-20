/** Fixtures of the stock battery, lot A: the plan's pizza and its order helpers. */
import { beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getAdmin, teardownTenantBySlug } from '../../journeys/fixtures/seed';

const SLUG = 'stock-batterie-lot-a';
export const db = getAdmin();

export let tenantId: string;
let categoryId: string;

export interface Pizza {
  dish: string;
  petit: string;
  grand: string;
  fromage: string;
  flour: string;
  cheese: string;
  tomato: string;
}

export async function seedIngredient(stock: number, cost: number): Promise<string> {
  const { data, error } = await db
    .from('ingredients')
    .insert({
      tenant_id: tenantId,
      name: `Ing-${randomUUID().slice(0, 8)}`,
      unit: 'g',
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

async function insertRow<T extends Record<string, unknown>>(
  table: string,
  row: T,
): Promise<string> {
  const { data, error } = await db.from(table).insert(row).select('id').single();
  if (error || !data) throw new Error(`seed ${table}: ${error?.message}`);
  return (data as { id: string }).id;
}

export async function recipeLine(
  dish: string,
  ingredient: string,
  quantity: number,
  scope: { variant_id?: string; modifier_id?: string } = {},
) {
  const { error } = await db.from('recipes').insert({
    tenant_id: tenantId,
    menu_item_id: dish,
    ingredient_id: ingredient,
    quantity_needed: quantity,
    ...scope,
  });
  if (error) throw new Error(`seed recipe: ${error.message}`);
}

/** The plan's pizza, with its own fresh ingredients. */
export async function seedPizza(
  stock = { flour: 10_000, cheese: 2_000, tomato: 5_000 },
): Promise<Pizza> {
  const flour = await seedIngredient(stock.flour, 0.6);
  const cheese = await seedIngredient(stock.cheese, 4.5);
  const tomato = await seedIngredient(stock.tomato, 0.8);
  const dish = await insertRow('menu_items', {
    tenant_id: tenantId,
    category_id: categoryId,
    name: `Pizza-${randomUUID().slice(0, 8)}`,
    price: 3000,
    is_available: true,
  });
  const petit = await insertRow('item_price_variants', {
    tenant_id: tenantId,
    menu_item_id: dish,
    variant_name_fr: 'Petit',
    price: 3000,
  });
  const grand = await insertRow('item_price_variants', {
    tenant_id: tenantId,
    menu_item_id: dish,
    variant_name_fr: 'Grand',
    price: 4500,
  });
  const fromage = await insertRow('item_modifiers', {
    tenant_id: tenantId,
    menu_item_id: dish,
    name: '+ fromage',
    price: 500,
  });
  await recipeLine(dish, tomato, 80);
  await recipeLine(dish, cheese, 60);
  await recipeLine(dish, flour, 200, { variant_id: petit });
  await recipeLine(dish, flour, 350, { variant_id: grand });
  await recipeLine(dish, cheese, 50, { modifier_id: fromage });
  return { dish, petit, grand, fromage, flour, cheese, tomato };
}

export interface Line {
  dish: string;
  quantity: number;
  price: number;
  variant?: string;
  modifiers?: Array<{ id: string; price: number }>;
}

/** Creates the order through the real creation function, as the app does. */
export async function order(lines: Line[]): Promise<string> {
  const total = lines.reduce(
    (sum, l) => sum + l.quantity * (l.price + (l.modifiers ?? []).reduce((s, m) => s + m.price, 0)),
    0,
  );
  const { data, error } = await db.rpc('create_order_with_items', {
    p_tenant_id: tenantId,
    p_order_number: null,
    p_total: total,
    p_display_currency: 'XOF',
    p_service_type: 'takeaway',
    p_items: lines.map((l) => ({
      menu_item_id: l.dish,
      item_name: 'Pizza',
      quantity: l.quantity,
      price_at_order: l.price,
      modifiers: (l.modifiers ?? []).map((m) => ({ id: m.id, name: '+ fromage', price: m.price })),
      ...(l.variant ? { variant_id: l.variant } : {}),
    })),
  });
  if (error || !data) throw new Error(`create order: ${error?.message}`);
  return (data as { orderId: string }).orderId;
}

export async function stockOf(ingredientId: string): Promise<number> {
  const { data, error } = await db
    .from('ingredients')
    .select('current_stock')
    .eq('id', ingredientId)
    .single();
  if (error || !data) throw new Error(`read stock: ${error?.message}`);
  return Number(data.current_stock);
}

export async function stocks(p: Pizza) {
  return {
    flour: await stockOf(p.flour),
    cheese: await stockOf(p.cheese),
    tomato: await stockOf(p.tomato),
  };
}

export async function isAvailable(dish: string): Promise<boolean> {
  const { data, error } = await db
    .from('menu_items')
    .select('is_available')
    .eq('id', dish)
    .single();
  if (error || !data) throw new Error(`read dish: ${error?.message}`);
  return data.is_available as boolean;
}

export async function lossesOf(orderId: string) {
  const { data: o } = await db.from('orders').select('kitchen_id').eq('id', orderId).single();
  const { data, error } = await db
    .from('stock_movements')
    .select('ingredient_id, quantity')
    .eq('tenant_id', tenantId)
    .eq('reference_id', o?.kitchen_id as string)
    .eq('movement_type', 'loss');
  if (error) throw new Error(`read losses: ${error.message}`);
  return Object.fromEntries((data ?? []).map((m) => [m.ingredient_id, Number(m.quantity)]));
}

export const destock = async (orderId: string) => {
  const { error } = await db.rpc('destock_order', { p_order_id: orderId, p_tenant_id: tenantId });
  if (error) throw new Error(`destock: ${error.message}`);
};
export const restock = async (orderId: string) => {
  const { error } = await db.rpc('restock_order', { p_order_id: orderId, p_tenant_id: tenantId });
  if (error) throw new Error(`restock: ${error.message}`);
};
export async function cancel(orderId: string, served: boolean) {
  if (served) {
    const { error: iErr } = await db
      .from('order_items')
      .update({ item_status: 'served' })
      .eq('order_id', orderId);
    if (iErr) throw new Error(`serve items: ${iErr.message}`);
  }
  const { error } = await db
    .from('orders')
    .update({ status: 'cancelled', served_at: served ? new Date().toISOString() : null })
    .eq('id', orderId)
    .eq('tenant_id', tenantId);
  if (error) throw new Error(`cancel: ${error.message}`);
}

/** Registers the tenant of the lot A battery around the calling test file. */
export function registerLotATenant(): void {
  beforeAll(async () => {
    await teardownTenantBySlug(SLUG);
    tenantId = await insertRow('tenants', {
      slug: SLUG,
      name: 'Batterie lot A',
      is_active: true,
      subscription_status: 'trial',
      trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    });
    const menu = await insertRow('menus', {
      tenant_id: tenantId,
      name: 'Menu LA',
      slug: 'menu-la',
    });
    categoryId = await insertRow('categories', {
      tenant_id: tenantId,
      menu_id: menu,
      name: 'Pizzas',
    });
  });

  afterAll(async () => {
    await teardownTenantBySlug(SLUG);
  });
}

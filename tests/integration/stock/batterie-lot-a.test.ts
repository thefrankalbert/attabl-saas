/**
 * Stock battery, lot A (plan: stock-batterie-tests.md, cases 3 and 4, findings
 * N1 and D1), against a REAL local Postgres (`pnpm test:db`).
 *
 * The pizza of the plan, hand-computed:
 * - common lines: 80 g tomato, 60 g cheese;
 * - size Petit: 200 g flour; size Grand: 350 g flour;
 * - supplement "+ fromage": 50 g cheese.
 * Costs: flour 0.6 F/g, cheese 4.5 F/g, tomato 0.8 F/g.
 */
import { describe, it, expect } from 'vitest';
import {
  db,
  tenantId,
  seedIngredient,
  recipeLine,
  seedPizza,
  order,
  stocks,
  stockOf,
  isAvailable,
  lossesOf,
  destock,
  restock,
  cancel,
  registerLotATenant,
} from './lot-a-fixtures';

registerLotATenant();

describe('stock battery, lot A (real Postgres)', () => {
  it('case 3: one Petit + one Grand deduct the flour of each size', async () => {
    const p = await seedPizza();
    const id = await order([
      { dish: p.dish, quantity: 1, price: 3000, variant: p.petit },
      { dish: p.dish, quantity: 1, price: 4500, variant: p.grand },
    ]);
    await destock(id);

    // Flour 10 000 - 200 - 350; tomato 5 000 - 2 x 80; cheese 2 000 - 2 x 60.
    expect(await stocks(p)).toEqual({ flour: 9_450, cheese: 1_880, tomato: 4_840 });

    // N1: the size is kept on each line, by its id.
    const { data: rows, error } = await db
      .from('order_items')
      .select('variant_id')
      .eq('order_id', id);
    if (error) throw new Error(error.message);
    expect((rows ?? []).map((r) => r.variant_id).sort()).toEqual([p.petit, p.grand].sort());
  });

  it('case 4: two Grand with "+ fromage" deduct the supplement per unit', async () => {
    const p = await seedPizza();
    const id = await order([
      {
        dish: p.dish,
        quantity: 2,
        price: 4500,
        variant: p.grand,
        modifiers: [{ id: p.fromage, price: 500 }],
      },
    ]);
    await destock(id);

    // Cheese 2 000 - 2 x 60 - 2 x 50; flour 10 000 - 2 x 350; tomato 5 000 - 2 x 80.
    expect(await stocks(p)).toEqual({ flour: 9_300, cheese: 1_780, tomato: 4_840 });
  });

  it('a supplement taken twice on one line is deducted twice', async () => {
    const p = await seedPizza();
    const id = await order([
      {
        dish: p.dish,
        quantity: 1,
        price: 3000,
        variant: p.petit,
        modifiers: [
          { id: p.fromage, price: 500 },
          { id: p.fromage, price: 500 },
        ],
      },
    ]);
    await destock(id);
    // Cheese 2 000 - 60 - 2 x 50.
    expect((await stocks(p)).cheese).toBe(1_840);
  });

  it('a line without a size (older orders) only takes the common lines', async () => {
    const p = await seedPizza();
    const id = await order([{ dish: p.dish, quantity: 1, price: 3000 }]);
    await destock(id);
    expect(await stocks(p)).toEqual({ flour: 10_000, cheese: 1_940, tomato: 4_920 });
  });

  it('cancelled before service: every gram of size and supplement comes back', async () => {
    const p = await seedPizza();
    const id = await order([
      {
        dish: p.dish,
        quantity: 2,
        price: 4500,
        variant: p.grand,
        modifiers: [{ id: p.fromage, price: 500 }],
      },
    ]);
    await destock(id);
    await cancel(id, false);
    await restock(id);
    expect(await stocks(p)).toEqual({ flour: 10_000, cheese: 2_000, tomato: 5_000 });
    expect(await lossesOf(id)).toEqual({});
  });

  it('served then cancelled: the loss equals what the sized dish used', async () => {
    const p = await seedPizza();
    const id = await order([
      {
        dish: p.dish,
        quantity: 2,
        price: 4500,
        variant: p.grand,
        modifiers: [{ id: p.fromage, price: 500 }],
      },
    ]);
    await destock(id);
    await cancel(id, true);
    await restock(id);
    expect(await stocks(p)).toEqual({ flour: 9_300, cheese: 1_780, tomato: 4_840 });
    expect(await lossesOf(id)).toEqual({ [p.flour]: -700, [p.cheese]: -220, [p.tomato]: -160 });
  });

  it('refuses a size that belongs to another dish, in the order and in the recipe', async () => {
    const p = await seedPizza();
    const other = await seedPizza();
    await expect(
      order([{ dish: p.dish, quantity: 1, price: 3000, variant: other.petit }]),
    ).rejects.toThrow();
    await expect(recipeLine(p.dish, p.flour, 100, { variant_id: other.grand })).rejects.toThrow();
    await expect(
      recipeLine(p.dish, p.flour, 100, { modifier_id: other.fromage }),
    ).rejects.toThrow();
    // Witness: the same line with the dish's own size is accepted.
    await expect(
      recipeLine(p.dish, p.tomato, 10, { variant_id: p.grand }),
    ).resolves.toBeUndefined();
  });

  it('availability: flour used by every size hides the dish, a supplement never does', async () => {
    // Flour 300: one Grand (350 g) takes it below zero. Both sizes need flour.
    const p = await seedPizza({ flour: 300, cheese: 2_000, tomato: 5_000 });
    await destock(await order([{ dish: p.dish, quantity: 1, price: 4500, variant: p.grand }]));
    expect(await stockOf(p.flour)).toBe(-50);
    expect(await isAvailable(p.dish)).toBe(false);

    // Supplement-only ingredient: 40 g, the supplement needs 50 g.
    const q = await seedPizza();
    const extra = await seedIngredient(40, 1);
    await recipeLine(q.dish, extra, 50, { modifier_id: q.fromage });
    await destock(
      await order([
        {
          dish: q.dish,
          quantity: 1,
          price: 3000,
          variant: q.petit,
          modifiers: [{ id: q.fromage, price: 500 }],
        },
      ]),
    );
    expect(await stockOf(extra)).toBe(-10);
    expect(await isAvailable(q.dish)).toBe(true);

    // Size-only ingredient (Grand only): Petit can still be sold.
    const r = await seedPizza();
    const olive = await seedIngredient(10, 1);
    await recipeLine(r.dish, olive, 20, { variant_id: r.grand });
    await destock(await order([{ dish: r.dish, quantity: 1, price: 4500, variant: r.grand }]));
    expect(await stockOf(olive)).toBe(-10);
    expect(await isAvailable(r.dish)).toBe(true);
  });

  it('margins cost each line with its own size and supplements', async () => {
    const p = await seedPizza();
    const id = await order([
      { dish: p.dish, quantity: 1, price: 3000, variant: p.petit },
      {
        dish: p.dish,
        quantity: 1,
        price: 4500,
        variant: p.grand,
        modifiers: [{ id: p.fromage, price: 500 }],
      },
    ]);
    const { error: payErr } = await db
      .from('orders')
      .update({ payment_status: 'paid' })
      .eq('id', id)
      .eq('tenant_id', tenantId);
    if (payErr) throw new Error(`pay: ${payErr.message}`);

    const { data, error } = await db.rpc('get_dish_margins', {
      p_tenant_id: tenantId,
      p_start_date: new Date(Date.now() - 3_600_000).toISOString(),
      p_end_date: new Date(Date.now() + 3_600_000).toISOString(),
    });
    if (error) throw new Error(`margins: ${error.message}`);
    const row = (data as Array<{ item_id: string; unit_cost: number; food_cost_pct: number }>).find(
      (r) => r.item_id === p.dish,
    );
    // Petit: 64 + 270 + 120 = 454. Grand + fromage: 64 + 270 + 210 + 225 = 769.
    // Average cost (454 + 769) / 2 = 611.5. Revenue as the report counts it
    // today: price_at_order only, 3 000 + 4 500 = 7 500, so 1 223 / 7 500 = 16.3 %.
    expect(Number(row?.unit_cost)).toBe(611.5);
    expect(Number(row?.food_cost_pct)).toBe(16.3);
  });

  it('a supplement without a cost hides the margin only of the sales that took it', async () => {
    const p = await seedPizza();
    const olive = await seedIngredient(1_000, 0);
    await recipeLine(p.dish, olive, 20, { modifier_id: p.fromage });
    const margins = async () => {
      const { data, error } = await db.rpc('get_dish_margins', {
        p_tenant_id: tenantId,
        p_start_date: new Date(Date.now() - 3_600_000).toISOString(),
        p_end_date: new Date(Date.now() + 3_600_000).toISOString(),
      });
      if (error) throw new Error(`margins: ${error.message}`);
      return (data as Array<{ item_id: string; cost_complete: boolean }>).find(
        (r) => r.item_id === p.dish,
      );
    };
    const paid = async (id: string) => {
      const { error } = await db
        .from('orders')
        .update({ payment_status: 'paid' })
        .eq('id', id)
        .eq('tenant_id', tenantId);
      if (error) throw new Error(`pay: ${error.message}`);
    };

    await paid(await order([{ dish: p.dish, quantity: 1, price: 3000, variant: p.petit }]));
    expect((await margins())?.cost_complete).toBe(true);

    await paid(
      await order([
        {
          dish: p.dish,
          quantity: 1,
          price: 4500,
          variant: p.grand,
          modifiers: [{ id: p.fromage, price: 500 }],
        },
      ]),
    );
    expect((await margins())?.cost_complete).toBe(false);
  });
});

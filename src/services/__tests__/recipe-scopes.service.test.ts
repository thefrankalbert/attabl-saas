import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRecipeScopesService } from '../recipe-scopes.service';

type Result = { data: unknown; error: unknown };

/** One chainable query per table; records every filter it receives. */
function fakeDb(results: Record<string, Result>) {
  const calls: Record<string, Array<[string, unknown]>> = {};
  const from = vi.fn((table: string) => {
    calls[table] = [];
    const q = {
      select: () => q,
      eq: (col: string, val: unknown) => {
        calls[table].push([col, val]);
        return q;
      },
      order: () => Promise.resolve(results[table]),
    };
    return q;
  });
  return { db: { from } as unknown as SupabaseClient, calls };
}

describe('createRecipeScopesService.getRecipeScopesForItem', () => {
  it('returns the sizes and supplements of the dish, filtered by tenant', async () => {
    const { db, calls } = fakeDb({
      item_price_variants: { data: [{ id: 'v1', variant_name_fr: 'Grand' }], error: null },
      item_modifiers: { data: [{ id: 'm1', name: '+ fromage' }], error: null },
    });
    const scopes = await createRecipeScopesService(db).getRecipeScopesForItem('dish-1', 'tenant-A');
    expect(scopes).toEqual({
      sizes: [{ id: 'v1', name: 'Grand' }],
      supplements: [{ id: 'm1', name: '+ fromage' }],
    });
    for (const table of ['item_price_variants', 'item_modifiers']) {
      expect(calls[table]).toContainEqual(['tenant_id', 'tenant-A']);
      expect(calls[table]).toContainEqual(['menu_item_id', 'dish-1']);
    }
  });

  it('a dish without sizes or supplements gets two empty lists', async () => {
    const { db } = fakeDb({
      item_price_variants: { data: null, error: null },
      item_modifiers: { data: [], error: null },
    });
    const scopes = await createRecipeScopesService(db).getRecipeScopesForItem('dish-1', 'tenant-A');
    expect(scopes).toEqual({ sizes: [], supplements: [] });
  });

  it('throws when a read fails, so the screen never shows a partial sheet', async () => {
    const { db } = fakeDb({
      item_price_variants: { data: [], error: null },
      item_modifiers: { data: null, error: { message: 'boom' } },
    });
    await expect(
      createRecipeScopesService(db).getRecipeScopesForItem('dish-1', 'tenant-A'),
    ).rejects.toThrow('Erreur chargement des tailles');
  });
});

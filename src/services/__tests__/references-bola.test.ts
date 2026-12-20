/**
 * Veille lot 1 bis, F2 : une reference recue du client (menu, plat, categorie)
 * qui appartient a un AUTRE restaurant est refusee par le service, avant toute
 * ecriture. Avant, seul un declencheur `*_same_tenant` en base la refusait.
 *
 * Chaque cas a son temoin positif : la meme reference du bon restaurant passe.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createArgAwareSupabaseMock,
  type ArgAwareSupabaseMock,
} from './helpers/arg-aware-supabase-mock';
import { createCategoryService } from '../category.service';
import { createModifierService } from '../modifier.service';
import { createSuggestionService } from '../suggestion.service';
import { createMenuItemService } from '../menu-item.service';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
// Le controle de doublon de nom est teste a part (duplicate-name.test.ts).
vi.mock('../duplicate-name', () => ({ assertNameAvailable: vi.fn() }));

const TENANT_A = 'tenant-aaaa';
const TENANT_B = 'tenant-bbbb';

let db: ArgAwareSupabaseMock;
const client = (): SupabaseClient => db as unknown as SupabaseClient;

beforeEach(() => {
  db = createArgAwareSupabaseMock();
  db.seed('menus', [
    { id: 'menu-A', tenant_id: TENANT_A },
    { id: 'menu-B', tenant_id: TENANT_B },
  ]);
  db.seed('menu_items', [
    { id: 'item-A', tenant_id: TENANT_A, category_id: 'cat-A' },
    { id: 'item-A2', tenant_id: TENANT_A, category_id: 'cat-A' },
    { id: 'item-B', tenant_id: TENANT_B, category_id: 'cat-B' },
  ]);
  db.seed('categories', [
    { id: 'cat-A', tenant_id: TENANT_A, menu_id: 'menu-A' },
    { id: 'cat-B', tenant_id: TENANT_B, menu_id: 'menu-B' },
  ]);
  db.seed('item_modifiers', []);
  db.seed('item_suggestions', []);
});

describe('categories : menu_id d un autre restaurant', () => {
  it('assignCategoryToMenu(cat A, menu B) : NOT_FOUND, aucune ecriture', async () => {
    await expect(
      createCategoryService(client()).assignCategoryToMenu('cat-A', 'menu-B', TENANT_A),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('categories').find((r) => r.id === 'cat-A')?.menu_id).toBe('menu-A');
  });

  it('temoin : assignCategoryToMenu(cat A, menu A) ecrit', async () => {
    db.seed('menus', [
      { id: 'menu-A', tenant_id: TENANT_A },
      { id: 'menu-A2', tenant_id: TENANT_A },
    ]);
    await createCategoryService(client()).assignCategoryToMenu('cat-A', 'menu-A2', TENANT_A);
    expect(db.rows('categories').find((r) => r.id === 'cat-A')?.menu_id).toBe('menu-A2');
  });

  it('createCategory avec menu B : NOT_FOUND, rien insere', async () => {
    await expect(
      createCategoryService(client()).createCategory({
        name: 'Desserts',
        tenant_id: TENANT_A,
        menu_id: 'menu-B',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('categories')).toHaveLength(2);
  });

  it('updateCategory avec menu B : NOT_FOUND, categorie inchangee', async () => {
    await expect(
      createCategoryService(client()).updateCategory('cat-A', {
        name: 'Plats',
        tenant_id: TENANT_A,
        menu_id: 'menu-B',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('categories').find((r) => r.id === 'cat-A')?.menu_id).toBe('menu-A');
  });

  it('temoin : createCategory avec menu A insere', async () => {
    await createCategoryService(client()).createCategory({
      name: 'Desserts',
      tenant_id: TENANT_A,
      menu_id: 'menu-A',
    });
    expect(db.rows('categories')).toHaveLength(3);
  });
});

describe('modificateurs : menu_item_id d un autre restaurant', () => {
  const base = { name: 'Sauce', price: 0, is_available: true, display_order: 0 };

  it('createModifier sur le plat de B : NOT_FOUND, rien insere', async () => {
    await expect(
      createModifierService(client()).createModifier({
        ...base,
        tenant_id: TENANT_A,
        menu_item_id: 'item-B',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('item_modifiers')).toHaveLength(0);
  });

  it('temoin : createModifier sur le plat de A insere', async () => {
    await createModifierService(client()).createModifier({
      ...base,
      tenant_id: TENANT_A,
      menu_item_id: 'item-A',
    });
    expect(db.rows('item_modifiers')).toHaveLength(1);
  });
});

describe('suggestions : plats d un autre restaurant', () => {
  const base = { tenant_id: TENANT_A, suggestion_type: 'pairing' as const, display_order: 0 };

  it.each([
    ['plat source de B', { menu_item_id: 'item-B', suggested_item_id: 'item-A' }],
    ['plat suggere de B', { menu_item_id: 'item-A', suggested_item_id: 'item-B' }],
  ])('%s : NOT_FOUND, rien insere', async (_label, ids) => {
    await expect(
      createSuggestionService(client()).createSuggestion({ ...base, ...ids }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('item_suggestions')).toHaveLength(0);
  });

  it('temoin : deux plats de A inseres', async () => {
    await createSuggestionService(client()).createSuggestion({
      ...base,
      menu_item_id: 'item-A',
      suggested_item_id: 'item-A2',
    });
    expect(db.rows('item_suggestions')).toHaveLength(1);
  });
});

describe('plats : category_id d un autre restaurant', () => {
  it('createMenuItem dans la categorie de B : NOT_FOUND, rien insere', async () => {
    await expect(
      createMenuItemService(client()).createMenuItem(TENANT_A, {
        name: 'Poulet',
        price: 1000,
        category_id: 'cat-B',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('menu_items')).toHaveLength(3);
  });

  it('updateMenuItem vers la categorie de B : NOT_FOUND, plat inchange', async () => {
    await expect(
      createMenuItemService(client()).updateMenuItem('item-A', TENANT_A, { category_id: 'cat-B' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rows('menu_items').find((r) => r.id === 'item-A')?.category_id).toBe('cat-A');
  });

  it('temoin : createMenuItem dans la categorie de A atteint l insertion', async () => {
    // Le mock n'attribue pas d'id a la ligne inseree : seule l'insertion compte ici.
    await createMenuItemService(client())
      .createMenuItem(TENANT_A, { name: 'Poulet', price: 1000, category_id: 'cat-A' })
      .catch(() => undefined);
    expect(db.rows('menu_items')).toHaveLength(4);
  });
});

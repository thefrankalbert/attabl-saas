import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createInventoryService } from '../inventory.service';
import { ServiceError } from '../errors';
import type { AdjustStockInput, RecipeLineInput, RecordLossInput } from '@/types/inventory.types';

// Mock the logger to avoid Sentry imports in tests
vi.mock('@/lib/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

/**
 * Helper to build a chainable mock Supabase client for inventory tests.
 *
 * The inventory service uses both `supabase.from(...)` chains and
 * `supabase.rpc(...)` calls, as well as `supabase.auth.getUser()`.
 */
function createMockSupabase() {
  // Terminal result that resolves by default
  const terminalResult = { data: null, error: null };

  // A flexible chain builder: every method returns itself so any
  // combination of .select().eq().eq().order() etc. works.
  function buildChain(terminal: { data: unknown; error: unknown } = terminalResult) {
    const chain: Record<string, unknown> = {};

    const self = new Proxy(chain, {
      get(_target, prop: string) {
        if (prop === 'then') return undefined; // not a thenable
        if (!chain[prop]) {
          // Terminal methods resolve; chainable methods return self
          chain[prop] = vi.fn().mockReturnValue(self);
        }
        return chain[prop];
      },
    });

    // Override terminal methods to resolve with data
    // We'll set the terminal on the final call, so callers can override.
    chain._resolve = vi.fn().mockResolvedValue(terminal);
    chain._self = self;

    return self;
  }

  // Store chains by table so tests can configure resolved data
  const tableChains: Record<string, ReturnType<typeof buildChain>> = {};

  // Aucun inventaire ouvert par defaut (stock d'ouverture, retrait manuel).
  const countLines = buildChain();
  (countLines as unknown as { limit: ReturnType<typeof vi.fn> }).limit = vi
    .fn()
    .mockResolvedValue({ data: [], error: null });
  tableChains.stock_count_lines = countLines;

  const mockFrom = vi.fn((table: string) => {
    if (!tableChains[table]) {
      tableChains[table] = buildChain();
    }
    return tableChains[table];
  });

  const mockRpc = vi.fn().mockResolvedValue({ data: null, error: null });

  const mockAuth = {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    }),
  };

  return {
    from: mockFrom,
    rpc: mockRpc,
    auth: mockAuth,
    _tableChains: tableChains,
  };
}

/** Cast mock to SupabaseClient for the service factory */
function asSupabase(mock: ReturnType<typeof createMockSupabase>): SupabaseClient {
  return mock as unknown as SupabaseClient;
}

describe('InventoryService', () => {
  let supabase: ReturnType<typeof createMockSupabase>;
  let service: ReturnType<typeof createInventoryService>;

  beforeEach(() => {
    supabase = createMockSupabase();
    service = createInventoryService(asSupabase(supabase));
  });

  // --- Ingredients --------------------------------------

  describe('createIngredient', () => {
    it('should create ingredient with defaults (current_stock=0, min_stock_alert=0, cost_per_unit=0)', async () => {
      const createdIngredient = {
        id: 'ing-new',
        tenant_id: 't1',
        name: 'Beurre',
        unit: 'kg',
        current_stock: 0,
        min_stock_alert: 0,
        cost_per_unit: 0,
        category: null,
      };

      const singleFn = vi.fn().mockResolvedValue({ data: createdIngredient, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn });

      const result = await service.createIngredient('t1', {
        name: 'Beurre',
        unit: 'kg',
      });

      expect(supabase.from).toHaveBeenCalledWith('ingredients');
      expect(insertFn).toHaveBeenCalledWith({
        tenant_id: 't1',
        name: 'Beurre',
        unit: 'kg',
        current_stock: 0,
        min_stock_alert: 0,
        cost_per_unit: 0,
        category: null,
        purchase_unit: null,
        units_per_purchase: 1,
      });
      expect(result).toEqual(createdIngredient);
    });

    it('persists purchase_unit and units_per_purchase (defaulting to null/1)', async () => {
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-p' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn });

      await service.createIngredient('t1', {
        name: 'Coca',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      expect(insertFn).toHaveBeenCalledWith(
        expect.objectContaining({ purchase_unit: 'casier', units_per_purchase: 24 }),
      );

      // Omitted -> null label + identity factor 1.
      await service.createIngredient('t1', { name: 'Sel', unit: 'kg' });
      expect(insertFn).toHaveBeenLastCalledWith(
        expect.objectContaining({ purchase_unit: null, units_per_purchase: 1 }),
      );
    });

    it('routes an opening quantity through the ledger RPC, never into the insert', async () => {
      // The whole stock screen rests on current_stock == SUM(movements).
      // Writing the opening quantity into the column left stock with no movement
      // behind it: 13 ingredients were adrift in prod on 2026-11-08.
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-open' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn });
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });

      const result = await service.createIngredient('t1', {
        name: 'Riz',
        unit: 'kg',
        current_stock: 60,
      });

      expect(insertFn).toHaveBeenCalledWith(expect.objectContaining({ current_stock: 0 }));
      expect(supabase.rpc).toHaveBeenCalledWith('set_opening_stock', {
        p_tenant_id: 't1',
        p_ingredient_id: 'ing-open',
        p_quantity: 60,
        p_created_by: 'user-1',
      });
      expect(result.current_stock).toBe(60);
    });

    it('removes the ingredient when the opening movement cannot be written', async () => {
      // Two statements instead of one insert: a failure in the second must not
      // leave an empty ingredient behind. There is NO unique constraint on
      // (tenant_id, name), so the owner retyping it would end up with two
      // "Riz", one at zero, both pickable in a recipe.
      const deleteEq = vi.fn().mockReturnThis();
      const deleteChain = { delete: vi.fn().mockReturnThis(), eq: deleteEq };
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-orphan' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn, ...deleteChain });
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INGREDIENT_NOT_FOUND' } });

      await expect(
        service.createIngredient('t1', { name: 'Riz', unit: 'kg', current_stock: 60 }),
      ).rejects.toThrow(ServiceError);

      expect(deleteChain.delete).toHaveBeenCalled();
      expect(deleteEq).toHaveBeenCalledWith('id', 'ing-orphan');
      expect(deleteEq).toHaveBeenCalledWith('tenant_id', 't1');
    });

    // Controle PR #618: with the RESTRICT key, a failed undo leaves a product
    // behind. It must be logged, never swallowed.
    it('logs the undo failure instead of ignoring it', async () => {
      const { logger } = await import('@/lib/logger');
      vi.mocked(logger.error).mockClear();
      const secondEq = vi.fn().mockResolvedValue({ error: { message: 'boom' }, count: null });
      const firstEq = vi.fn().mockReturnValue({ eq: secondEq });
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-orphan' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({
        insert: insertFn,
        delete: vi.fn().mockReturnValue({ eq: firstEq }),
      });
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INGREDIENT_NOT_FOUND' } });

      await expect(
        service.createIngredient('t1', { name: 'Riz', unit: 'kg', current_stock: 60 }),
      ).rejects.toThrow(ServiceError);
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('annulation'),
        expect.objectContaining({ ingredientId: 'ing-orphan', tenantId: 't1' }),
      );
    });

    it('writes no opening movement when no stock is given', async () => {
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-zero' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn });
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });

      await service.createIngredient('t1', { name: 'Sel', unit: 'kg' });

      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it('should throw INTERNAL ServiceError on insert error', async () => {
      const singleFn = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'unique constraint' } });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const insertFn = vi.fn().mockReturnValue({ select: selectFn });
      supabase.from = vi.fn().mockReturnValue({ insert: insertFn });

      await expect(
        service.createIngredient('t1', { name: 'Duplicate', unit: 'kg' }),
      ).rejects.toThrow(ServiceError);
      await expect(
        service.createIngredient('t1', { name: 'Duplicate', unit: 'kg' }),
      ).rejects.toMatchObject({ code: 'INTERNAL' });
    });
  });

  describe('updateIngredient', () => {
    it('should update specific fields', async () => {
      const updated = {
        id: 'ing-1',
        tenant_id: 't1',
        name: 'Farine T55',
        unit: 'kg',
        min_stock_alert: 5,
      };

      const singleFn = vi.fn().mockResolvedValue({ data: updated, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const eqTenant = vi.fn().mockReturnValue({ select: selectFn });
      const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
      const updateFn = vi.fn().mockReturnValue({ eq: eqId });
      supabase.from = vi.fn().mockReturnValue({ update: updateFn });

      const input = { name: 'Farine T55', min_stock_alert: 5 };
      const result = await service.updateIngredient('ing-1', 't1', input);

      expect(supabase.from).toHaveBeenCalledWith('ingredients');
      expect(updateFn).toHaveBeenCalledWith(input);
      expect(eqId).toHaveBeenCalledWith('id', 'ing-1');
      expect(eqTenant).toHaveBeenCalledWith('tenant_id', 't1');
      expect(result).toEqual(updated);
    });

    it('never writes current_stock (mass-assignment guard: stock moves only via the ledger)', async () => {
      const singleFn = vi.fn().mockResolvedValue({ data: { id: 'ing-1' }, error: null });
      const selectFn = vi.fn().mockReturnValue({ single: singleFn });
      const eqTenant = vi.fn().mockReturnValue({ select: selectFn });
      const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
      const updateFn = vi.fn().mockReturnValue({ eq: eqId });
      supabase.from = vi.fn().mockReturnValue({ update: updateFn });

      // Crafted input with an extra current_stock key (TS types are not a runtime
      // boundary). It must be dropped by the service column allowlist.
      const crafted = { name: 'Farine', current_stock: 999999 } as unknown as Parameters<
        typeof service.updateIngredient
      >[2];
      await service.updateIngredient('ing-1', 't1', crafted);

      const payload = updateFn.mock.calls[0][0];
      expect('current_stock' in payload).toBe(false);
      expect(payload).toMatchObject({ name: 'Farine' });
    });
  });

  // --- Recipes ------------------------------------------

  describe('getRecipesForItem', () => {
    it('should return recipes with ingredient details (joined)', async () => {
      const mockRecipes = [
        {
          id: 'r1',
          menu_item_id: 'mi-1',
          ingredient_id: 'ing-1',
          quantity_needed: 0.2,
          ingredient: { id: 'ing-1', name: 'Farine', unit: 'kg', current_stock: 10 },
        },
      ];

      // BUG-34: getRecipesForItem now validates menu_item_id belongs to tenant first
      let callCount = 0;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- test mock keeps the `table` signature even though this branch doesn't use it
      supabase.from = vi.fn().mockImplementation((table: string) => {
        callCount++;
        if (callCount === 1) {
          // First call: menu_items validation with maybeSingle (non-deleted items only)
          const maybeSingleFn = vi.fn().mockResolvedValue({ data: { id: 'mi-1' }, error: null });
          const isFn = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
          const eqTenant = vi.fn().mockReturnValue({ is: isFn });
          const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
          const selectFn = vi.fn().mockReturnValue({ eq: eqId });
          return { select: selectFn };
        }
        // Second call: recipes query
        const eqTenant = vi.fn().mockResolvedValue({ data: mockRecipes, error: null });
        const eqMenuItem = vi.fn().mockReturnValue({ eq: eqTenant });
        const selectFn = vi.fn().mockReturnValue({ eq: eqMenuItem });
        return { select: selectFn };
      });

      const result = await service.getRecipesForItem('mi-1', 't1');

      expect(supabase.from).toHaveBeenCalledWith('menu_items');
      expect(supabase.from).toHaveBeenCalledWith('recipes');
      expect(result).toEqual(mockRecipes);
    });
  });

  describe('setRecipe', () => {
    it('should validate menu item and ingredients, then save atomically via set_recipe_tx', async () => {
      const lines: RecipeLineInput[] = [
        { ingredient_id: 'ing-1', quantity_needed: 0.5, notes: 'sifted' },
        { ingredient_id: 'ing-2', quantity_needed: 0.1 },
      ];

      const rpc = vi.fn().mockResolvedValue({ error: null });
      supabase.rpc = rpc;
      supabase.from = vi.fn().mockImplementation((table: string) => {
        if (table === 'menu_items') {
          const maybeSingleFn = vi.fn().mockResolvedValue({ data: { id: 'mi-1' }, error: null });
          const isFn = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
          const eqTenant = vi.fn().mockReturnValue({ is: isFn });
          const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
          return { select: vi.fn().mockReturnValue({ eq: eqId }) };
        }
        if (table === 'ingredients') {
          const inFn = vi.fn().mockResolvedValue({
            data: [{ id: 'ing-1' }, { id: 'ing-2' }],
            error: null,
          });
          const eqActive = vi.fn().mockReturnValue({ in: inFn });
          const eqTenant = vi.fn().mockReturnValue({ eq: eqActive });
          return { select: vi.fn().mockReturnValue({ eq: eqTenant }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      });

      await service.setRecipe('t1', 'mi-1', lines);

      expect(supabase.from).toHaveBeenCalledWith('menu_items');
      expect(supabase.from).toHaveBeenCalledWith('ingredients');
      expect(rpc).toHaveBeenCalledWith('set_recipe_tx', {
        p_tenant_id: 't1',
        p_menu_item_id: 'mi-1',
        p_lines: [
          {
            ingredient_id: 'ing-1',
            quantity_needed: 0.5,
            notes: 'sifted',
            variant_id: null,
            modifier_id: null,
          },
          {
            ingredient_id: 'ing-2',
            quantity_needed: 0.1,
            notes: null,
            variant_id: null,
            modifier_id: null,
          },
        ],
      });
    });

    it('should reject duplicate ingredients', async () => {
      const lines: RecipeLineInput[] = [
        { ingredient_id: 'ing-1', quantity_needed: 0.5 },
        { ingredient_id: 'ing-1', quantity_needed: 0.1 },
      ];

      supabase.from = vi.fn().mockImplementation((table: string) => {
        if (table === 'menu_items') {
          const maybeSingleFn = vi.fn().mockResolvedValue({ data: { id: 'mi-1' }, error: null });
          const isFn = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
          const eqTenant = vi.fn().mockReturnValue({ is: isFn });
          const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
          return { select: vi.fn().mockReturnValue({ eq: eqId }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      });

      await expect(service.setRecipe('t1', 'mi-1', lines)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    });

    function mockRecipeTables(ingredientIds: string[]) {
      supabase.from = vi.fn().mockImplementation((table: string) => {
        if (table === 'menu_items') {
          const maybeSingleFn = vi.fn().mockResolvedValue({ data: { id: 'mi-1' }, error: null });
          const isFn = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
          const eqTenant = vi.fn().mockReturnValue({ is: isFn });
          const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
          return { select: vi.fn().mockReturnValue({ eq: eqId }) };
        }
        if (table === 'ingredients') {
          const inFn = vi.fn().mockResolvedValue({
            data: ingredientIds.map((id) => ({ id })),
            error: null,
          });
          const eqActive = vi.fn().mockReturnValue({ in: inFn });
          const eqTenant = vi.fn().mockReturnValue({ eq: eqActive });
          return { select: vi.fn().mockReturnValue({ eq: eqTenant }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      });
    }

    it('accepts one ingredient in the common part, in a size and in a supplement (lot A)', async () => {
      const rpc = vi.fn().mockResolvedValue({ error: null });
      supabase.rpc = rpc;
      mockRecipeTables(['ing-1']);
      await service.setRecipe('t1', 'mi-1', [
        { ingredient_id: 'ing-1', quantity_needed: 60 },
        { ingredient_id: 'ing-1', quantity_needed: 200, variant_id: 'var-1' },
        { ingredient_id: 'ing-1', quantity_needed: 50, modifier_id: 'mod-1' },
      ]);
      const sent = rpc.mock.calls[0][1] as { p_lines: Record<string, unknown>[] };
      expect(sent.p_lines.map((l) => [l.variant_id, l.modifier_id])).toEqual([
        [null, null],
        ['var-1', null],
        [null, 'mod-1'],
      ]);
    });

    it('rejects the same ingredient twice in one size, and a line aimed at a size AND a supplement', async () => {
      supabase.rpc = vi.fn();
      mockRecipeTables(['ing-1']);
      await expect(
        service.setRecipe('t1', 'mi-1', [
          { ingredient_id: 'ing-1', quantity_needed: 1, variant_id: 'var-1' },
          { ingredient_id: 'ing-1', quantity_needed: 2, variant_id: 'var-1' },
        ]),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        service.setRecipe('t1', 'mi-1', [
          { ingredient_id: 'ing-1', quantity_needed: 1, variant_id: 'var-1', modifier_id: 'mod-1' },
        ]),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });
  });

  // --- Stock Operations ---------------------------------

  describe('destockOrder', () => {
    it('should call RPC destock_order and return count', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({ data: 5, error: null });

      const result = await service.destockOrder('order-1', 't1');

      expect(supabase.rpc).toHaveBeenCalledWith('destock_order', {
        p_order_id: 'order-1',
        p_tenant_id: 't1',
      });
      expect(result).toBe(5);
    });

    it('retries once after a deadlock, then succeeds', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { code: '40P01', message: 'deadlock' } })
        .mockResolvedValueOnce({ data: 3, error: null });

      await expect(service.destockOrder('order-1', 't1')).resolves.toBe(3);
      expect(supabase.rpc).toHaveBeenCalledTimes(2);
    });

    it('gives up after two attempts and throws, so the restaurant is told', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { code: '40P01', message: 'deadlock' } });

      await expect(service.destockOrder('order-1', 't1')).rejects.toMatchObject({
        code: 'INTERNAL',
      });
      expect(supabase.rpc).toHaveBeenCalledTimes(2);
    });

    it('does not retry other errors', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } });

      await expect(service.destockOrder('order-1', 't1')).rejects.toMatchObject({
        code: 'INTERNAL',
      });
      expect(supabase.rpc).toHaveBeenCalledTimes(1);
    });
  });

  describe('restockOrder', () => {
    it('retries once after a deadlock, then succeeds', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { code: '40P01', message: 'deadlock' } })
        .mockResolvedValueOnce({ data: 2, error: null });

      await expect(service.restockOrder('order-1', 't1')).resolves.toBe(2);
      expect(supabase.rpc).toHaveBeenCalledTimes(2);
    });

    it('does not retry other errors', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } });

      await expect(service.restockOrder('order-1', 't1')).rejects.toMatchObject({
        code: 'INTERNAL',
      });
      expect(supabase.rpc).toHaveBeenCalledTimes(1);
    });
  });

  describe('adjustStock', () => {
    it('should call adjust_ingredient_stock_tx atomically with signed delta, audit user and supplier', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 10, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'user-1' } },
        error: null,
      });

      const input: AdjustStockInput = {
        ingredient_id: 'ing-1',
        quantity: 10,
        movement_type: 'manual_add',
        notes: 'restocking',
        supplier_id: 'sup-1',
      };

      await service.adjustStock('t1', input);

      // Single atomic RPC - no separate stock_movements insert anymore.
      expect(rpc).toHaveBeenCalledWith('adjust_ingredient_stock_tx', {
        p_tenant_id: 't1',
        p_ingredient_id: 'ing-1',
        p_delta: 10,
        p_movement_type: 'manual_add',
        p_notes: 'restocking',
        p_created_by: 'user-1',
        p_supplier_id: 'sup-1',
      });
    });

    it('should surface INVALID_SUPPLIER from the RPC as a VALIDATION error', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INVALID_SUPPLIER' } });
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'u' } },
        error: null,
      });

      const input: AdjustStockInput = {
        ingredient_id: 'ing-1',
        quantity: 5,
        movement_type: 'manual_add',
        supplier_id: 'sup-other-tenant',
      };

      await expect(service.adjustStock('t1', input)).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('should use negative delta for manual_remove type', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 0, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'user-1' } },
        error: null,
      });

      const input: AdjustStockInput = {
        ingredient_id: 'ing-1',
        quantity: 3,
        movement_type: 'manual_remove',
      };

      await service.adjustStock('t1', input);

      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_delta: -3, p_movement_type: 'manual_remove' }),
      );
    });

    it('should pass the current user id to the RPC for the audit trail', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 1, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'audit-user-42' } },
        error: null,
      });

      const input: AdjustStockInput = {
        ingredient_id: 'ing-1',
        quantity: 1,
        movement_type: 'manual_add',
      };

      await service.adjustStock('t1', input);

      expect(supabase.auth.getUser).toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_created_by: 'audit-user-42' }),
      );
    });
  });

  describe('adjustStock: depassement de quantite', () => {
    it("dit que la quantite est trop grande au lieu d'une erreur generique", async () => {
      supabase.rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: '22003', message: 'numeric field overflow' },
      });

      await expect(
        service.adjustStock('t1', {
          ingredient_id: 'ing-1',
          quantity: 99999999999,
          movement_type: 'manual_add',
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
        message: expect.stringContaining('trop grande'),
      });
    });
  });

  describe('receiveStock', () => {
    function mockIngredientFetch(ingredient: Record<string, unknown> | null) {
      const maybeSingleFn = vi.fn().mockResolvedValue({ data: ingredient, error: null });
      const eqTenant = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
      const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
      const selectFn = vi.fn().mockReturnValue({ eq: eqId });
      supabase.from = vi.fn().mockReturnValue({ select: selectFn });
      return { selectFn, eqId, eqTenant };
    }

    it('converts a purchase-unit receipt and calls adjust_ingredient_stock_tx with the base delta', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 48, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi
        .fn()
        .mockResolvedValue({ data: { user: { id: 'user-7' } }, error: null });

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 2,
        inPurchaseUnit: true,
      });

      expect(rpc).toHaveBeenCalledTimes(1);
      const [fn, args] = rpc.mock.calls[0];
      expect(fn).toBe('adjust_ingredient_stock_tx');
      expect(args).toMatchObject({
        p_tenant_id: 't1',
        p_ingredient_id: 'ing-1',
        p_delta: 48,
        p_movement_type: 'manual_add',
        p_created_by: 'user-7',
      });
      // Note carries the purchase-unit breakdown for the ledger trail.
      expect(String(args.p_notes)).toContain('casier');
      expect(String(args.p_notes)).toContain('48');
    });

    it('filters the ingredient fetch by id AND tenant_id', async () => {
      const { eqId, eqTenant } = mockIngredientFetch({
        id: 'ing-1',
        unit: 'kg',
        purchase_unit: null,
        units_per_purchase: 1,
      });
      supabase.rpc = vi.fn().mockResolvedValue({ data: 5, error: null });

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 5,
        inPurchaseUnit: false,
      });

      expect(eqId).toHaveBeenCalledWith('id', 'ing-1');
      expect(eqTenant).toHaveBeenCalledWith('tenant_id', 't1');
    });

    it('passes the quantity through unchanged when not receiving in purchase unit', async () => {
      mockIngredientFetch({ id: 'ing-1', unit: 'kg', purchase_unit: null, units_per_purchase: 1 });
      const rpc = vi.fn().mockResolvedValue({ data: 5, error: null });
      supabase.rpc = rpc;

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 5,
        inPurchaseUnit: false,
      });

      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_delta: 5, p_movement_type: 'manual_add' }),
      );
    });

    it('throws NOT_FOUND when the ingredient does not exist for the tenant', async () => {
      mockIngredientFetch(null);
      supabase.rpc = vi.fn();

      await expect(
        service.receiveStock('t1', { ingredient_id: 'ing-x', quantity: 1, inPurchaseUnit: true }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('forwards supplier_id and appends the operator note to the auto breakdown', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 48, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi
        .fn()
        .mockResolvedValue({ data: { user: { id: 'user-7' } }, error: null });

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 2,
        inPurchaseUnit: true,
        supplier_id: 'sup-1',
        notes: 'livraison du matin',
      });

      const [, args] = rpc.mock.calls[0];
      expect(args.p_supplier_id).toBe('sup-1');
      // Auto breakdown preserved AND the user note appended after an ASCII hyphen.
      expect(String(args.p_notes)).toBe('Recu: 2 casier (48 bouteille) - livraison du matin');
    });

    it('keeps just the auto breakdown when no operator note is typed', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 48, error: null });
      supabase.rpc = rpc;

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 2,
        inPurchaseUnit: true,
        notes: '   ',
      });

      const [, args] = rpc.mock.calls[0];
      expect(String(args.p_notes)).toBe('Recu: 2 casier (48 bouteille)');
      expect(args.p_supplier_id).toBeUndefined();
    });

    it('maps INVALID_SUPPLIER from the RPC to a VALIDATION error', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'kg',
        purchase_unit: null,
        units_per_purchase: 1,
      });
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INVALID_SUPPLIER' } });

      await expect(
        service.receiveStock('t1', {
          ingredient_id: 'ing-1',
          quantity: 5,
          inPurchaseUnit: false,
          supplier_id: 'sup-other-tenant',
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });
  });

  describe('prix d achat a la reception (cout moyen pondere)', () => {
    function mockIngredientFetch(ingredient: Record<string, unknown>) {
      const maybeSingleFn = vi.fn().mockResolvedValue({ data: ingredient, error: null });
      const eqTenant = vi.fn().mockReturnValue({ maybeSingle: maybeSingleFn });
      const eqId = vi.fn().mockReturnValue({ eq: eqTenant });
      supabase.from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq: eqId }) });
    }

    it('adjustStock: transmet le prix par unite de stock pour une reception', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 20, error: null });
      supabase.rpc = rpc;

      await service.adjustStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 5,
        movement_type: 'manual_add',
        unit_cost: 1600,
      });

      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_delta: 5, p_unit_cost: 1600 }),
      );
    });

    it('adjustStock: sans prix, p_unit_cost reste absent (le cout ne change pas)', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 20, error: null });
      supabase.rpc = rpc;

      await service.adjustStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 5,
        movement_type: 'manual_add',
      });

      const [, args] = rpc.mock.calls[0];
      expect(args.p_unit_cost).toBeUndefined();
      // Temoin: la cle disparait du JSON envoye, donc le code en ligne reste compatible.
      expect(JSON.parse(JSON.stringify(args))).not.toHaveProperty('p_unit_cost');
    });

    it('adjustStock: refuse un prix sur un retrait sans appeler la base', async () => {
      const rpc = vi.fn();
      supabase.rpc = rpc;

      await expect(
        service.adjustStock('t1', {
          ingredient_id: 'ing-1',
          quantity: 1,
          movement_type: 'manual_remove',
          unit_cost: 900,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(rpc).not.toHaveBeenCalled();
    });

    it('adjustStock: INVALID_UNIT_COST de la base devient une erreur de saisie', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: '22023', message: 'INVALID_UNIT_COST: 0' },
      });

      await expect(
        service.adjustStock('t1', {
          ingredient_id: 'ing-1',
          quantity: 1,
          movement_type: 'manual_add',
          unit_cost: 1,
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
        message: expect.stringContaining("Prix d'achat"),
      });
    });

    it('receiveStock: un prix par casier est converti en prix par bouteille', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 48, error: null });
      supabase.rpc = rpc;

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 2,
        inPurchaseUnit: true,
        unit_cost: 12000,
      });

      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_delta: 48, p_unit_cost: 500 }),
      );
    });

    // D5 (lot C stock) : un seul facteur pour la quantite ET le prix, comme
    // Odoo, ERPNext et Tryton. 1 kg a 4 500 F pour un produit en g : +1000 g a
    // 4,5 F/g. Avant : 4 500 F/g (prix divise par units_per_purchase = 1),
    // soit un cout moyen, une valorisation et des marges faux d'un facteur 1000.
    it.each([
      { unit: 'g', purchase: 'kg', upp: 1, qty: 1, cost: 4500, delta: 1000, unitCost: 4.5 },
      { unit: 'cl', purchase: 'L', upp: 1, qty: 2, cost: 1500, delta: 200, unitCost: 15 },
      { unit: 'kg', purchase: 'g', upp: 1, qty: 500, cost: 4.5, delta: 0.5, unitCost: 4500 },
    ])(
      'receiveStock: achat en $purchase pour un produit en $unit, prix converti par le meme facteur',
      async ({ unit, purchase, upp, qty, cost, delta, unitCost }) => {
        mockIngredientFetch({
          id: 'ing-1',
          unit,
          purchase_unit: purchase,
          units_per_purchase: upp,
        });
        const rpc = vi.fn().mockResolvedValue({ data: delta, error: null });
        supabase.rpc = rpc;

        await service.receiveStock('t1', {
          ingredient_id: 'ing-1',
          quantity: qty,
          inPurchaseUnit: true,
          unit_cost: cost,
        });

        expect(rpc).toHaveBeenCalledWith(
          'adjust_ingredient_stock_tx',
          expect.objectContaining({ p_delta: delta, p_unit_cost: unitCost }),
        );
      },
    );

    it('receiveStock: en unite de base, le prix passe tel quel', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'kg',
        purchase_unit: 'sac',
        units_per_purchase: 50,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 5, error: null });
      supabase.rpc = rpc;

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 5,
        inPurchaseUnit: false,
        unit_cost: 1600,
      });

      expect(rpc).toHaveBeenCalledWith(
        'adjust_ingredient_stock_tx',
        expect.objectContaining({ p_delta: 5, p_unit_cost: 1600 }),
      );
    });

    it('receiveStock: sans prix, p_unit_cost reste absent', async () => {
      mockIngredientFetch({
        id: 'ing-1',
        unit: 'bouteille',
        purchase_unit: 'casier',
        units_per_purchase: 24,
      });
      const rpc = vi.fn().mockResolvedValue({ data: 48, error: null });
      supabase.rpc = rpc;

      await service.receiveStock('t1', {
        ingredient_id: 'ing-1',
        quantity: 2,
        inPurchaseUnit: true,
      });

      const [, args] = rpc.mock.calls[0];
      expect(args.p_unit_cost).toBeUndefined();
    });
  });

  describe('recordLoss', () => {
    it('calls record_loss_tx with abs(quantity), reason, notes and audit user', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 4, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'loss-user' } },
        error: null,
      });

      const input: RecordLossInput = {
        ingredient_id: 'ing-1',
        quantity: 3,
        reason_code: 'breakage',
        notes: 'dropped a crate',
      };

      await service.recordLoss('t1', input);

      expect(supabase.auth.getUser).toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledWith('record_loss_tx', {
        p_tenant_id: 't1',
        p_ingredient_id: 'ing-1',
        p_quantity: 3,
        p_reason_code: 'breakage',
        p_notes: 'dropped a crate',
        p_created_by: 'loss-user',
      });
    });

    it('passes the magnitude even if a negative quantity slips through', async () => {
      const rpc = vi.fn().mockResolvedValue({ data: 0, error: null });
      supabase.rpc = rpc;
      supabase.auth.getUser = vi.fn().mockResolvedValue({
        data: { user: { id: 'u' } },
        error: null,
      });

      await service.recordLoss('t1', {
        ingredient_id: 'ing-1',
        quantity: -5,
        reason_code: 'theft',
      });

      expect(rpc).toHaveBeenCalledWith(
        'record_loss_tx',
        expect.objectContaining({ p_quantity: 5, p_reason_code: 'theft' }),
      );
    });

    it('maps INGREDIENT_NOT_FOUND to NOT_FOUND', async () => {
      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INGREDIENT_NOT_FOUND' } });
      supabase.auth.getUser = vi
        .fn()
        .mockResolvedValue({ data: { user: { id: 'u' } }, error: null });

      await expect(
        service.recordLoss('t1', { ingredient_id: 'ing-x', quantity: 1, reason_code: 'other' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('maps INVALID_REASON and INVALID_QUANTITY to VALIDATION', async () => {
      supabase.auth.getUser = vi
        .fn()
        .mockResolvedValue({ data: { user: { id: 'u' } }, error: null });

      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INVALID_REASON' } });
      await expect(
        service.recordLoss('t1', { ingredient_id: 'ing-1', quantity: 1, reason_code: 'other' }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });

      supabase.rpc = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'INVALID_QUANTITY' } });
      await expect(
        service.recordLoss('t1', { ingredient_id: 'ing-1', quantity: 1, reason_code: 'other' }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('maps a generic RPC error to INTERNAL', async () => {
      supabase.auth.getUser = vi
        .fn()
        .mockResolvedValue({ data: { user: { id: 'u' } }, error: null });
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } });

      await expect(
        service.recordLoss('t1', { ingredient_id: 'ing-1', quantity: 1, reason_code: 'other' }),
      ).rejects.toMatchObject({ code: 'INTERNAL' });
    });
  });

  describe('getLossesByReason', () => {
    it('calls get_losses_by_reason with the tenant and date window and returns rows', async () => {
      const mockRows = [
        { reason_code: 'breakage', nb_movements: 2, total_qty: 5, total_cost_value: 1000 },
      ];
      const rpc = vi.fn().mockResolvedValue({ data: mockRows, error: null });
      supabase.rpc = rpc;

      const result = await service.getLossesByReason('t1', {
        startDate: '2026-01-01',
        endDate: '2026-01-31',
      });

      expect(rpc).toHaveBeenCalledWith('get_losses_by_reason', {
        p_tenant_id: 't1',
        p_start: '2026-01-01',
        p_end: '2026-01-31',
      });
      expect(result).toEqual(mockRows);
    });

    it('throws INTERNAL on rpc error', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } });

      await expect(service.getLossesByReason('t1')).rejects.toMatchObject({ code: 'INTERNAL' });
    });
  });

  describe('restockOrder', () => {
    it('should call RPC restock_order and return count', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({ data: 2, error: null });

      const result = await service.restockOrder('order-1', 't1');

      expect(supabase.rpc).toHaveBeenCalledWith('restock_order', {
        p_order_id: 'order-1',
        p_tenant_id: 't1',
      });
      expect(result).toBe(2);
    });
  });

  describe('setOpeningStock', () => {
    it('should call RPC set_opening_stock', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });

      await service.setOpeningStock('t1', 'ing-1', 50);

      expect(supabase.rpc).toHaveBeenCalledWith('set_opening_stock', {
        p_tenant_id: 't1',
        p_ingredient_id: 'ing-1',
        p_quantity: 50,
        p_created_by: 'user-1',
      });
    });

    it("envoie la quantite saisie telle quelle (REMPLACE le stock, ne s'ajoute pas)", async () => {
      // La fonction SQL set_opening_stock ecrit current_stock = p_quantity et le
      // mouvement `opening` pour l'ECART (p_quantity - stock avant). Le service ne
      // doit donc jamais convertir en delta lui-meme: 10 puis ouverture 5 = 5.
      supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });

      await service.setOpeningStock('t1', 'ing-1', 5);

      const rpc = supabase.rpc as unknown as ReturnType<typeof vi.fn>;
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('set_opening_stock');
      expect(rpc.mock.calls[0][1]).toMatchObject({ p_quantity: 5 });
      expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_delta');
    });

    it('dit que la quantite est trop grande quand la colonne deborde', async () => {
      supabase.rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: '22003', message: 'numeric field overflow' },
      });

      await expect(service.setOpeningStock('t1', 'ing-1', 99999999999)).rejects.toMatchObject({
        code: 'VALIDATION',
        message: expect.stringContaining('trop grande'),
      });
    });
  });

  // --- Stock Status & Movements -------------------------

  describe('getStockStatus', () => {
    it('should call RPC get_stock_status', async () => {
      const mockStatus = [
        { id: 'ing-1', name: 'Farine', current_stock: 10, is_low: false },
        { id: 'ing-2', name: 'Sel', current_stock: 1, is_low: true },
      ];
      supabase.rpc = vi.fn().mockResolvedValue({ data: mockStatus, error: null });

      const result = await service.getStockStatus('t1');

      expect(supabase.rpc).toHaveBeenCalledWith('get_stock_status', {
        p_tenant_id: 't1',
      });
      expect(result).toEqual(mockStatus);
    });
  });

  // --- mapStockMovementRow ------------------------------

  describe('mapStockMovementRow', () => {
    // Import the pure mapper directly so we test it in isolation
    it('maps a flat RPC row with all fields', async () => {
      const { mapStockMovementRow } = await import('../inventory.service');
      const row: Record<string, unknown> = {
        id: 'mov-1',
        tenant_id: 't1',
        ingredient_id: 'ing-1',
        movement_type: 'manual_remove',
        quantity: -2,
        reference_id: null,
        notes: 'Retrait manuel',
        reason_code: 'breakage',
        created_by: 'user-1',
        supplier_id: 'sup-1',
        created_at: '2026-07-03T10:00:00Z',
        author_name: 'Amadou Diallo',
        ingredient_name: 'Eau minerale',
        ingredient_unit: 'L',
        supplier_name: 'FourniPro',
      };

      const result = mapStockMovementRow(row);

      expect(result.id).toBe('mov-1');
      expect(result.movement_type).toBe('manual_remove');
      expect(result.reason_code).toBe('breakage');
      expect(result.author_name).toBe('Amadou Diallo');
      expect(result.ingredient).toEqual({ name: 'Eau minerale', unit: 'L' });
      expect(result.supplier).toEqual({ id: 'sup-1', name: 'FourniPro' });
    });

    it('maps a row with no ingredient_name to undefined ingredient', async () => {
      const { mapStockMovementRow } = await import('../inventory.service');
      const row: Record<string, unknown> = {
        id: 'mov-2',
        tenant_id: 't1',
        ingredient_id: 'ing-2',
        movement_type: 'order_destock',
        quantity: -1,
        reference_id: null,
        notes: null,
        reason_code: null,
        created_by: null,
        supplier_id: null,
        created_at: '2026-07-03T11:00:00Z',
        author_name: null,
        ingredient_name: null,
        ingredient_unit: null,
        supplier_name: null,
      };

      const result = mapStockMovementRow(row);

      expect(result.ingredient).toBeUndefined();
      expect(result.supplier).toBeNull();
      expect(result.author_name).toBeNull();
      expect(result.reason_code).toBeNull();
    });
  });
});

describe('inventaire ouvert', () => {
  const ouvert = () => {
    const mock = createMockSupabase();
    const lines = mock._tableChains.stock_count_lines as unknown as {
      limit: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      select: ReturnType<typeof vi.fn>;
    };
    lines.limit.mockResolvedValue({ data: [{ id: 'l1' }], error: null });
    return { mock, lines, service: createInventoryService(asSupabase(mock)) };
  };
  const input = { ingredient_id: 'ing-1', quantity: 2 };

  it('refuse le retrait manuel et le stock d ouverture, sans rien ecrire', async () => {
    const { mock, lines, service } = ouvert();
    await expect(
      service.adjustStock('t1', { ...input, movement_type: 'manual_remove' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      service.adjustStock('t1', { ...input, movement_type: 'adjustment' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(service.setOpeningStock('t1', 'ing-1', 5)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(lines.eq).toHaveBeenCalledWith('tenant_id', 't1');
    expect(lines.eq).toHaveBeenCalledWith('ingredient_id', 'ing-1');
    expect(lines.eq).toHaveBeenCalledWith('stock_counts.status', 'open');
    // Sans !inner, tout article deja compte un jour serait bloque.
    expect(lines.select).toHaveBeenCalledWith('id, stock_counts!inner(status)');
  });

  it('laisse passer une reception', async () => {
    const { mock, service } = ouvert();
    await service.adjustStock('t1', { ...input, movement_type: 'manual_add' });
    expect(mock.rpc).toHaveBeenCalledWith('adjust_ingredient_stock_tx', expect.anything());
  });
});

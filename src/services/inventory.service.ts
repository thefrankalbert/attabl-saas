/**
 * Inventory Service - Stock management, recipes, and destock operations
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError, uniqueConflictOr } from '@/services/errors';
import { logger } from '@/lib/logger';
import { withActiveMenuItems } from '@/lib/menu-items-query';
import { convertToBaseUnit, purchaseFactor } from '@/lib/inventory/unit-conversion';
import type {
  Ingredient,
  IngredientUnit,
  Recipe,
  StockMovement,
  StockStatus,
  CreateIngredientInput,
  UpdateIngredientInput,
  ReceiveStockInput,
  RecipeLineInput,
  AdjustStockInput,
  RecordLossInput,
  LossByReason,
  MovementType,
  ReasonCode,
  StockCount,
  StockCountLine,
  StockCountLineInput,
  OpenStockCountInput,
} from '@/types/inventory.types';

// --- Pure row mapper -------------------------------------
// Shared between the service and the client hook so the flat RPC row
// is transformed in exactly one place.
export function mapStockMovementRow(row: Record<string, unknown>): StockMovement {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    ingredient_id: row.ingredient_id as string,
    movement_type: row.movement_type as MovementType,
    quantity: row.quantity as number,
    reference_id: (row.reference_id as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    reason_code: (row.reason_code as ReasonCode | null) ?? null,
    created_by: (row.created_by as string | null) ?? null,
    supplier_id: (row.supplier_id as string | null) ?? null,
    created_at: row.created_at as string,
    author_name: (row.author_name as string | null) ?? null,
    order_number: (row.order_number as string | null) ?? null,
    ingredient:
      row.ingredient_name != null
        ? {
            name: row.ingredient_name as string,
            unit: row.ingredient_unit as IngredientUnit,
          }
        : undefined,
    supplier:
      row.supplier_id != null && row.supplier_name != null
        ? { id: row.supplier_id as string, name: row.supplier_name as string }
        : null,
  };
}

export interface InventoryService {
  createIngredient(tenantId: string, input: CreateIngredientInput): Promise<Ingredient>;
  updateIngredient(
    ingredientId: string,
    tenantId: string,
    input: UpdateIngredientInput,
  ): Promise<Ingredient>;
  getRecipesForItem(menuItemId: string, tenantId: string): Promise<Recipe[]>;
  setRecipe(tenantId: string, menuItemId: string, lines: RecipeLineInput[]): Promise<void>;
  destockOrder(orderId: string, tenantId: string, createdBy?: string): Promise<number>;
  restockOrder(orderId: string, tenantId: string, createdBy?: string): Promise<number>;
  adjustStock(tenantId: string, input: AdjustStockInput): Promise<void>;
  receiveStock(tenantId: string, input: ReceiveStockInput): Promise<void>;
  recordLoss(tenantId: string, input: RecordLossInput): Promise<void>;
  getLossesByReason(
    tenantId: string,
    filters?: { startDate?: string; endDate?: string },
  ): Promise<LossByReason[]>;
  setOpeningStock(tenantId: string, ingredientId: string, quantity: number): Promise<void>;
  getStockStatus(tenantId: string): Promise<StockStatus[]>;
  getRecipesOverview(tenantId: string): Promise<{
    menuItems: {
      id: string;
      name: string;
      category_id: string | null;
      is_available: boolean;
    }[];
    recipeItemIds: Set<string>;
  }>;
  // --- Physical Stock Count (#12) ----------------------
  openStockCount(tenantId: string, input: OpenStockCountInput): Promise<string>;
  listStockCounts(tenantId: string): Promise<StockCount[]>;
  getStockCount(
    tenantId: string,
    countId: string,
  ): Promise<{ count: StockCount; lines: StockCountLine[] }>;
  saveStockCountLines(
    tenantId: string,
    countId: string,
    lines: StockCountLineInput[],
  ): Promise<void>;
  commitStockCount(tenantId: string, countId: string): Promise<number>;
  cancelStockCount(tenantId: string, countId: string): Promise<void>;
}

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };

// Deadlock (40P01) or serialization failure (40001): Postgres rolled the whole
// call back. Only for RPCs that are safe to replay (destock_order and
// restock_order are idempotent; commit_stock_count refuses a closed count): one more
// try is then safe. Two attempts at most; a second failure goes back to the
// caller, which logs it, reports it and tells the restaurant.
async function retryOnLockConflict(
  call: () => PromiseLike<RpcResult>,
  label: string,
  context: Record<string, string>,
): Promise<RpcResult> {
  const first = await call();
  const code = first.error?.code;
  if (code !== '40P01' && code !== '40001') return first;
  logger.warn(`${label} retried after a lock conflict`, { ...context, code });
  return call();
}

const QUANTITY_TOO_LARGE_MESSAGE =
  'La quantité est trop grande pour le stock (9 999 999 au maximum).';

// Depassement de la colonne numeric(10,3): sans ce cas, l'ecran affichait une
// erreur generique sans dire que c'est la quantite qu'il faut reduire.
function isNumericOverflow(error: { code?: string; message?: string }): boolean {
  return error.code === '22003' || /numeric field overflow/i.test(error.message ?? '');
}

const INVALID_UNIT_COST_MESSAGE =
  "Prix d'achat invalide : il doit être supérieur à 0 et se saisit seulement pour une réception.";

/**
 * Set an ingredient's quantity through the canonical ledger path: the RPC writes
 * the 'opening' movement for the DELTA, so current_stock never moves without a
 * matching row in stock_movements. Shared by creation and the opening-stock
 * screen (no `this`, so the service object can safely be destructured).
 */
async function applyOpeningStock(
  supabase: SupabaseClient,
  tenantId: string,
  ingredientId: string,
  quantity: number,
): Promise<void> {
  // Stamp the acting user on the ledger movement (anti-vol traceability).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.rpc('set_opening_stock', {
    p_tenant_id: tenantId,
    p_ingredient_id: ingredientId,
    p_quantity: quantity,
    p_created_by: user?.id || undefined,
  });

  if (error) {
    if (error.message?.includes('INGREDIENT_NOT_FOUND')) {
      throw new ServiceError('Article en stock introuvable', 'NOT_FOUND', error);
    }
    if (isNumericOverflow(error)) {
      throw new ServiceError(QUANTITY_TOO_LARGE_MESSAGE, 'VALIDATION', error);
    }
    throw new ServiceError("Erreur stock d'ouverture", 'INTERNAL', error);
  }
}

/**
 * Refuse de remplacer ou de retirer a la main le stock d'un article en cours de
 * comptage : la validation de l'inventaire retirerait l'ecart une seconde fois.
 * ponytail: controle applicatif, pas dans la transaction de la RPC ; le rendre
 * atomique demande une migration.
 */
async function assertNotBeingCounted(
  supabase: SupabaseClient,
  tenantId: string,
  ingredientId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('stock_count_lines')
    .select('id, stock_counts!inner(status)')
    .eq('tenant_id', tenantId)
    .eq('ingredient_id', ingredientId)
    .eq('stock_counts.status', 'open')
    .limit(1);
  if (error) throw new ServiceError('Erreur vérification inventaire', 'INTERNAL', error);
  if (data.length > 0) {
    throw new ServiceError('Un inventaire est en cours pour cet article', 'CONFLICT');
  }
}

export function createInventoryService(supabase: SupabaseClient): InventoryService {
  return {
    // --- Ingredients --------------------------------------

    async createIngredient(tenantId: string, input: CreateIngredientInput): Promise<Ingredient> {
      // The row is ALWAYS born at 0: an opening quantity goes through the
      // canonical ledger path below.
      //
      // Writing input.current_stock straight into the column broke the ledger
      // invariant (current_stock == SUM(stock_movements.quantity)) for the whole
      // life of the ingredient: the opening quantity existed as stock but as no
      // movement. Measured on prod 2026-11-08: 13 ingredients adrift, each by
      // exactly its opening quantity (Riz 60 / ledger 0, Boeuf hache 7.850 /
      // ledger -0.150). The stock screen was right, the history could not
      // explain it, and "reconcile" would have booked a fake adjustment to hide
      // the gap. updateIngredient already excluded current_stock for this very
      // reason - creation was the hole.
      const openingStock = input.current_stock ?? 0;
      const { data, error } = await supabase
        .from('ingredients')
        .insert({
          tenant_id: tenantId,
          name: input.name,
          unit: input.unit,
          current_stock: 0,
          min_stock_alert: input.min_stock_alert ?? 0,
          cost_per_unit: input.cost_per_unit ?? 0,
          category: input.category || null,
          purchase_unit: input.purchase_unit ?? null,
          units_per_purchase: input.units_per_purchase ?? 1,
        })
        .select(
          'id, tenant_id, name, unit, current_stock, min_stock_alert, cost_per_unit, category, is_active, purchase_unit, units_per_purchase, created_at, updated_at',
        )
        .single();

      if (error)
        throw uniqueConflictOr(
          error,
          'Un article en stock porte déjà ce nom.',
          'Erreur création article en stock',
        );
      const created = data as Ingredient;

      if (openingStock > 0) {
        // Same RPC as the "Stock d'ouverture" screen: sets the quantity AND
        // records the matching 'opening' movement.
        try {
          await applyOpeningStock(supabase, tenantId, created.id, openingStock);
        } catch (openingError) {
          // Two statements instead of one insert means a half-done creation is
          // now possible. Left alone, the ingredient would sit at 0 while the
          // screen showed an error, the owner would retype it, and - there is NO
          // unique constraint on (tenant_id, name) - they would end up with two
          // "Riz", one empty, both pickable in a recipe. So the row is removed
          // and the caller sees a clean failure.
          // ponytail: compensating delete, because it needs no migration. The
          // airtight version is a single RPC that creates the row AND opens its
          // stock in one transaction.
          const { error: undoError, count } = await supabase
            .from('ingredients')
            .delete({ count: 'exact' })
            .eq('id', created.id)
            .eq('tenant_id', tenantId);
          if (undoError || count !== 1) {
            // The empty product stays: logged so it can be found and removed.
            logger.error('createIngredient: annulation impossible, article vide laisse en base', {
              ingredientId: created.id,
              tenantId,
              error: undoError?.message,
              count,
            });
          }
          throw openingError;
        }
        // current_stock is numeric(10,3) in base: report what the column now
        // holds, not the raw input, so the caller never shows a 4th decimal the
        // database has already rounded away.
        return { ...created, current_stock: Math.round(openingStock * 1000) / 1000 };
      }
      return created;
    },

    async updateIngredient(
      ingredientId: string,
      tenantId: string,
      input: UpdateIngredientInput,
    ): Promise<Ingredient> {
      // SECURITY: explicit column allowlist - never spread the raw input.
      // current_stock is deliberately excluded: stock only ever moves through the
      // ledger RPCs (adjust_ingredient_stock_tx / receiveStock / record_loss_tx),
      // which write a stock_movements row. Letting current_stock be set here would
      // break the invariant current_stock == SUM(signed ledger deltas). Undefined
      // keys are stripped by supabase-js JSON serialization, preserving partial
      // update semantics; an explicit null (e.g. category) clears the column.
      const updatePayload = {
        name: input.name,
        unit: input.unit,
        min_stock_alert: input.min_stock_alert,
        cost_per_unit: input.cost_per_unit,
        category: input.category,
        is_active: input.is_active,
        purchase_unit: input.purchase_unit,
        units_per_purchase: input.units_per_purchase,
      };
      const { data, error } = await supabase
        .from('ingredients')
        .update(updatePayload)
        .eq('id', ingredientId)
        .eq('tenant_id', tenantId)
        .select(
          'id, tenant_id, name, unit, current_stock, min_stock_alert, cost_per_unit, category, is_active, purchase_unit, units_per_purchase, created_at, updated_at',
        )
        .single();

      if (error)
        throw uniqueConflictOr(
          error,
          'Un article en stock porte déjà ce nom.',
          'Erreur mise à jour article en stock',
        );
      return data as Ingredient;
    },

    // --- Recipes (Fiches techniques) ----------------------

    async getRecipesForItem(menuItemId: string, tenantId: string): Promise<Recipe[]> {
      // BUG-34: Validate menu_item_id belongs to this tenant before querying recipes
      const { data: menuItem, error: menuItemError } = await withActiveMenuItems(
        supabase.from('menu_items').select('id').eq('id', menuItemId).eq('tenant_id', tenantId),
      ).maybeSingle();

      // Audit B52: une lecture en echec n'est pas "article introuvable".
      if (menuItemError) {
        throw new ServiceError('Erreur chargement article', 'INTERNAL', menuItemError);
      }
      if (!menuItem) {
        throw new ServiceError('Article non trouvé dans ce restaurant', 'NOT_FOUND');
      }

      const { data, error } = await supabase
        .from('recipes')
        .select('*, ingredient:ingredients(id, name, unit, current_stock)')
        .eq('menu_item_id', menuItemId)
        .eq('tenant_id', tenantId);

      if (error) throw new ServiceError('Erreur chargement recette', 'INTERNAL', error);
      return (data as Recipe[]) || [];
    },

    async setRecipe(tenantId: string, menuItemId: string, lines: RecipeLineInput[]): Promise<void> {
      const { data: menuItem, error: menuItemError } = await withActiveMenuItems(
        supabase.from('menu_items').select('id').eq('id', menuItemId).eq('tenant_id', tenantId),
      ).maybeSingle();

      // Audit B52: une lecture en echec n'est pas "article introuvable".
      if (menuItemError) {
        throw new ServiceError('Erreur chargement article', 'INTERNAL', menuItemError);
      }
      if (!menuItem) {
        throw new ServiceError('Article non trouvé dans ce restaurant', 'NOT_FOUND');
      }

      // Un meme article peut figurer dans la partie commune, dans une taille et
      // dans un supplement : le doublon se juge par (taille, supplement, article).
      const lineKeys = lines.map(
        (l) => `${l.variant_id ?? ''}:${l.modifier_id ?? ''}:${l.ingredient_id}`,
      );
      if (new Set(lineKeys).size !== lineKeys.length) {
        throw new ServiceError('Article en stock en double dans la fiche', 'VALIDATION');
      }
      if (lines.some((l) => l.variant_id && l.modifier_id)) {
        throw new ServiceError(
          'Une ligne vise une taille ou un supplement, pas les deux',
          'VALIDATION',
        );
      }
      const ingredientIds = [...new Set(lines.map((l) => l.ingredient_id))];

      for (const line of lines) {
        if (!line.ingredient_id) {
          throw new ServiceError('Article en stock manquant', 'VALIDATION');
        }
        if (!(Number(line.quantity_needed) > 0)) {
          throw new ServiceError('Quantité invalide pour un article en stock', 'VALIDATION');
        }
      }

      if (lines.length > 0) {
        const { data: ingredients, error: ingError } = await supabase
          .from('ingredients')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .in('id', ingredientIds);

        if (ingError) {
          throw new ServiceError(
            'Erreur de validation des articles en stock',
            'INTERNAL',
            ingError,
          );
        }
        if ((ingredients?.length ?? 0) !== ingredientIds.length) {
          throw new ServiceError('Un ou plusieurs articles en stock sont invalides', 'VALIDATION');
        }
      }

      // Atomic replace (delete + insert in one transaction) via RPC so a failed
      // insert can never leave the recipe wiped.
      const { error: rpcError } = await supabase.rpc('set_recipe_tx', {
        p_tenant_id: tenantId,
        p_menu_item_id: menuItemId,
        p_lines: lines.map((line) => ({
          ingredient_id: line.ingredient_id,
          quantity_needed: line.quantity_needed,
          notes: line.notes || null,
          variant_id: line.variant_id ?? null,
          modifier_id: line.modifier_id ?? null,
        })),
      });

      if (rpcError) throw new ServiceError('Erreur sauvegarde recette', 'INTERNAL', rpcError);
    },

    // --- Stock Operations ---------------------------------

    async destockOrder(orderId: string, tenantId: string, createdBy?: string): Promise<number> {
      const { data, error } = await retryOnLockConflict(
        () =>
          supabase.rpc('destock_order', {
            p_order_id: orderId,
            p_tenant_id: tenantId,
            // Acting user for traceability (anti-vol). NULL for the anon storefront
            // path (no operator); the POS/admin paths pass the authenticated user.
            p_created_by: createdBy || undefined,
          }),
        'destockOrder',
        { orderId, tenantId },
      );

      if (error) {
        throw new ServiceError('Erreur déstockage commande', 'INTERNAL', error);
      }
      const count = (data as number) ?? 0;
      if (count === 0) {
        logger.warn('destockOrder returned 0 items updated', { orderId, tenantId });
      }
      return count;
    },

    async restockOrder(orderId: string, tenantId: string, createdBy?: string): Promise<number> {
      // Reverses a prior destock when an order is cancelled/refunded. Idempotent:
      // the RPC skips ingredients already restocked for this order.
      const { data, error } = await retryOnLockConflict(
        () =>
          supabase.rpc('restock_order', {
            p_order_id: orderId,
            p_tenant_id: tenantId,
            p_created_by: createdBy || undefined,
          }),
        'restockOrder',
        { orderId, tenantId },
      );

      if (error) throw new ServiceError('Erreur restockage commande', 'INTERNAL', error);
      return (data as number) ?? 0;
    },

    async adjustStock(tenantId: string, input: AdjustStockInput): Promise<void> {
      // Determine stock change direction (callers pass a positive magnitude).
      const delta =
        input.movement_type === 'manual_add' || input.movement_type === 'opening'
          ? Math.abs(input.quantity)
          : -Math.abs(input.quantity);

      // A purchase price only means something for a receipt: it feeds the
      // weighted average cost computed by the RPC.
      if (input.unit_cost !== undefined && input.movement_type !== 'manual_add') {
        throw new ServiceError(INVALID_UNIT_COST_MESSAGE, 'VALIDATION');
      }

      // Receptions restent permises pendant un inventaire.
      if (input.movement_type !== 'manual_add') {
        await assertNotBeingCounted(supabase, tenantId, input.ingredient_id);
      }

      // Get current user for the audit trail.
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Atomic RPC: moves the stock by exactly the delta (it may go below zero,
      // like a sale - audit B142), records it as a movement, and validates the
      // supplier belongs to the tenant - all in one
      // transaction so the ledger always reconstructs current_stock.
      const { error } = await supabase.rpc('adjust_ingredient_stock_tx', {
        p_tenant_id: tenantId,
        p_ingredient_id: input.ingredient_id,
        p_delta: delta,
        p_movement_type: input.movement_type,
        p_notes: input.notes || undefined,
        p_created_by: user?.id || undefined,
        p_supplier_id: input.supplier_id || undefined,
        // Per base unit (the quantity here is already in the base unit).
        p_unit_cost: input.unit_cost,
      });

      if (error) {
        if (error.message?.includes('INVALID_SUPPLIER')) {
          throw new ServiceError('Fournisseur invalide', 'VALIDATION', error);
        }
        if (error.message?.includes('INVALID_UNIT_COST')) {
          throw new ServiceError(INVALID_UNIT_COST_MESSAGE, 'VALIDATION', error);
        }
        if (error.message?.includes('INGREDIENT_NOT_FOUND')) {
          throw new ServiceError('Article en stock introuvable', 'NOT_FOUND', error);
        }
        if (isNumericOverflow(error)) {
          throw new ServiceError(QUANTITY_TOO_LARGE_MESSAGE, 'VALIDATION', error);
        }
        throw new ServiceError('Erreur ajustement stock', 'INTERNAL', error);
      }
    },

    async receiveStock(tenantId: string, input: ReceiveStockInput): Promise<void> {
      // Load the ingredient (tenant-scoped) to read its base unit + purchase
      // conversion config. The ledger stays in base unit, so any purchase-unit
      // quantity is converted here BEFORE the manual_add path.
      const { data: ingredient, error: fetchError } = await supabase
        .from('ingredients')
        .select('id, unit, purchase_unit, units_per_purchase')
        .eq('id', input.ingredient_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (fetchError)
        throw new ServiceError(
          "Erreur de chargement de l'article en stock",
          'INTERNAL',
          fetchError,
        );
      if (!ingredient) throw new ServiceError('Article en stock introuvable', 'NOT_FOUND');

      const ing = ingredient as Pick<
        Ingredient,
        'id' | 'unit' | 'purchase_unit' | 'units_per_purchase'
      >;

      let baseQty: number;
      let autoNote: string;
      // The price is typed in the SAME unit as the quantity. The ledger and the
      // cost are per base unit: a price per purchase unit is divided by the
      // SAME factor as the quantity (1 casier of 24 at 12000 = 500 per
      // bouteille; 1 kg at 4500 = 4.5 per g). The RPC rounds it to 4 decimals
      // and computes the weighted average cost.
      let baseUnitCost: number | undefined = input.unit_cost;
      if (input.inPurchaseUnit) {
        try {
          baseQty = convertToBaseUnit({
            quantity: input.quantity,
            baseUnit: ing.unit,
            purchaseUnit: ing.purchase_unit,
            unitsPerPurchase: Number(ing.units_per_purchase),
          });
        } catch {
          throw new ServiceError('Facteur de conversion invalide', 'VALIDATION');
        }
        if (baseUnitCost !== undefined) {
          baseUnitCost =
            baseUnitCost /
            purchaseFactor({
              baseUnit: ing.unit,
              purchaseUnit: ing.purchase_unit,
              unitsPerPurchase: Number(ing.units_per_purchase),
            });
        }
        // ASCII-only ledger note describing the receipt, e.g. "Recu: 2 casier (48 bouteille)".
        autoNote = `Recu: ${input.quantity} ${ing.purchase_unit ?? ing.unit} (${baseQty} ${ing.unit})`;
      } else {
        baseQty = convertToBaseUnit({
          quantity: input.quantity,
          baseUnit: ing.unit,
          purchaseUnit: null,
          unitsPerPurchase: Number(ing.units_per_purchase),
        });
        autoNote = `Recu: ${baseQty} ${ing.unit}`;
      }

      // Keep the auto breakdown for the ledger trail; append the operator's
      // typed note when present (ASCII hyphen separator).
      const userNote = input.notes?.trim();
      const note = userNote ? `${autoNote} - ${userNote}` : autoNote;

      // Get the acting user for the audit trail (anti-vol traceability).
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Reuse the canonical manual-add ledger path: same atomic RPC as
      // adjustStock (exact delta, recorded as a movement, reconcilable).
      // supplier_id is forwarded for supplier attribution (validated by the RPC).
      const { error } = await supabase.rpc('adjust_ingredient_stock_tx', {
        p_tenant_id: tenantId,
        p_ingredient_id: input.ingredient_id,
        p_delta: baseQty,
        p_movement_type: 'manual_add',
        p_notes: note,
        p_created_by: user?.id || undefined,
        p_supplier_id: input.supplier_id || undefined,
        p_unit_cost: baseUnitCost,
      });

      if (error) {
        if (error.message?.includes('INVALID_SUPPLIER')) {
          throw new ServiceError('Fournisseur invalide', 'VALIDATION', error);
        }
        if (error.message?.includes('INVALID_UNIT_COST')) {
          throw new ServiceError(INVALID_UNIT_COST_MESSAGE, 'VALIDATION', error);
        }
        if (error.message?.includes('INGREDIENT_NOT_FOUND')) {
          throw new ServiceError('Article en stock introuvable', 'NOT_FOUND', error);
        }
        if (isNumericOverflow(error)) {
          throw new ServiceError(QUANTITY_TOO_LARGE_MESSAGE, 'VALIDATION', error);
        }
        throw new ServiceError('Erreur de réception du stock', 'INTERNAL', error);
      }
    },

    async recordLoss(tenantId: string, input: RecordLossInput): Promise<void> {
      // Stamp the acting user on the ledger movement (anti-vol traceability).
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Atomic RPC: clamps stock at >=0, records the ACTUAL applied delta as a
      // reconcilable 'loss' movement carrying reason_code, and auto-disables
      // dependent menu items when the ingredient hits 0 - all in one transaction.
      const { error } = await supabase.rpc('record_loss_tx', {
        p_tenant_id: tenantId,
        p_ingredient_id: input.ingredient_id,
        p_quantity: Math.abs(input.quantity),
        p_reason_code: input.reason_code,
        p_notes: input.notes || undefined,
        p_created_by: user?.id || undefined,
      });

      if (error) {
        if (error.message?.includes('INGREDIENT_NOT_FOUND')) {
          throw new ServiceError('Article en stock introuvable', 'NOT_FOUND', error);
        }
        if (
          error.message?.includes('INVALID_REASON') ||
          error.message?.includes('INVALID_QUANTITY')
        ) {
          throw new ServiceError('Perte invalide', 'VALIDATION', error);
        }
        throw new ServiceError('Erreur enregistrement perte', 'INTERNAL', error);
      }
    },

    async getLossesByReason(
      tenantId: string,
      filters?: { startDate?: string; endDate?: string },
    ): Promise<LossByReason[]> {
      const { data, error } = await supabase.rpc('get_losses_by_reason', {
        p_tenant_id: tenantId,
        p_start: filters?.startDate ?? undefined,
        p_end: filters?.endDate ?? undefined,
      });

      if (error) throw new ServiceError('Erreur rapport pertes', 'INTERNAL', error);
      return (data as LossByReason[]) || [];
    },

    // Stock d'ouverture saisi a l'ecran: REMPLACE le stock (ecart ecrit en
    // mouvement `opening`), via le meme chemin que la creation.
    async setOpeningStock(tenantId: string, ingredientId: string, quantity: number): Promise<void> {
      await assertNotBeingCounted(supabase, tenantId, ingredientId);
      await applyOpeningStock(supabase, tenantId, ingredientId, quantity);
    },

    // --- Stock Status & Movements -------------------------

    async getStockStatus(tenantId: string): Promise<StockStatus[]> {
      const { data, error } = await supabase.rpc('get_stock_status', {
        p_tenant_id: tenantId,
      });

      if (error) throw new ServiceError('Erreur statut stock', 'INTERNAL', error);
      return (data as StockStatus[]) || [];
    },

    /**
     * Load the menu items and the set of items that already have a recipe
     * configured. Used by the RecipesClient dashboard.
     */
    async getRecipesOverview(tenantId: string): Promise<{
      menuItems: {
        id: string;
        name: string;
        category_id: string | null;
        is_available: boolean;
      }[];
      recipeItemIds: Set<string>;
    }> {
      const [itemsRes, recipesRes] = await Promise.all([
        withActiveMenuItems(
          supabase
            .from('menu_items')
            .select('id, name, category_id, is_available')
            .eq('tenant_id', tenantId),
        ).order('name'),
        supabase.from('recipes').select('menu_item_id').eq('tenant_id', tenantId),
      ]);

      if (itemsRes.error) {
        throw new ServiceError('Erreur chargement articles', 'INTERNAL', itemsRes.error);
      }
      if (recipesRes.error) {
        throw new ServiceError('Erreur chargement recettes', 'INTERNAL', recipesRes.error);
      }

      const menuItems =
        (itemsRes.data as {
          id: string;
          name: string;
          category_id: string | null;
          is_available: boolean;
        }[]) || [];
      const recipeItemIds = new Set(
        (recipesRes.data || []).map((r: { menu_item_id: string }) => r.menu_item_id),
      );
      return { menuItems, recipeItemIds };
    },

    // --- Physical Stock Count (#12) ----------------------

    async openStockCount(tenantId: string, input: OpenStockCountInput): Promise<string> {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { data, error } = await supabase.rpc('open_stock_count', {
        p_tenant_id: tenantId,
        p_reference: input.reference ?? null,
        p_created_by: user?.id ?? null,
        p_ingredient_ids: input.ingredientIds ?? null,
      });

      if (error) {
        // The app-level open-check is racy; the partial unique index
        // (uniq_stock_counts_one_open) is the real guard and raises 23505 on a
        // concurrent open. Map both to the same CONFLICT so the UI stays coherent.
        if (error.message?.includes('OPEN_COUNT_EXISTS') || error.code === '23505') {
          throw new ServiceError('Un inventaire est déjà ouvert', 'CONFLICT', error);
        }
        if (error.message?.includes('NO_INGREDIENTS')) {
          throw new ServiceError('Aucun article en stock disponible', 'VALIDATION', error);
        }
        throw new ServiceError("Erreur de création de l'inventaire", 'INTERNAL', error);
      }
      return data as string;
    },

    async listStockCounts(tenantId: string): Promise<StockCount[]> {
      const { data, error } = await supabase
        .from('stock_counts')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw new ServiceError('Erreur chargement inventaires', 'INTERNAL', error);
      return (data as StockCount[]) || [];
    },

    async getStockCount(
      tenantId: string,
      countId: string,
    ): Promise<{ count: StockCount; lines: StockCountLine[] }> {
      const { data: countData, error: countError } = await supabase
        .from('stock_counts')
        .select('*')
        .eq('id', countId)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (countError)
        throw new ServiceError('Erreur chargement inventaire', 'INTERNAL', countError);
      if (!countData) throw new ServiceError('Inventaire introuvable', 'NOT_FOUND');

      const { data: linesData, error: linesError } = await supabase
        .from('stock_count_lines')
        .select('*, ingredient:ingredients(name, unit)')
        .eq('count_id', countId)
        .eq('tenant_id', tenantId);

      if (linesError)
        throw new ServiceError('Erreur chargement lignes inventaire', 'INTERNAL', linesError);

      const lines = ((linesData as StockCountLine[]) || []).sort((a, b) =>
        (a.ingredient?.name ?? '').localeCompare(b.ingredient?.name ?? ''),
      );

      return { count: countData as StockCount, lines };
    },

    async saveStockCountLines(
      tenantId: string,
      countId: string,
      lines: StockCountLineInput[],
    ): Promise<void> {
      const { error } = await supabase.rpc('save_stock_count_lines', {
        p_tenant_id: tenantId,
        p_count_id: countId,
        p_lines: lines,
      });

      if (error) {
        if (error.message?.includes('COUNT_NOT_FOUND')) {
          throw new ServiceError('Inventaire introuvable', 'NOT_FOUND', error);
        }
        if (error.message?.includes('COUNT_NOT_OPEN')) {
          throw new ServiceError('Inventaire non ouvert', 'CONFLICT', error);
        }
        if (error.message?.includes('INVALID_COUNTED_QTY')) {
          throw new ServiceError('Quantité comptée invalide', 'VALIDATION', error);
        }
        throw new ServiceError('Erreur sauvegarde lignes inventaire', 'INTERNAL', error);
      }
    },

    async commitStockCount(tenantId: string, countId: string): Promise<number> {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { data, error } = await retryOnLockConflict(
        () =>
          supabase.rpc('commit_stock_count', {
            p_tenant_id: tenantId,
            p_count_id: countId,
            p_committed_by: user?.id ?? null,
          }),
        'commitStockCount',
        { countId, tenantId },
      );

      if (error) {
        if (error.message?.includes('COUNT_NOT_FOUND')) {
          throw new ServiceError('Inventaire introuvable', 'NOT_FOUND', error);
        }
        if (error.message?.includes('COUNT_ALREADY_CLOSED')) {
          throw new ServiceError('Inventaire déjà clos', 'CONFLICT', error);
        }
        throw new ServiceError('Erreur validation inventaire', 'INTERNAL', error);
      }
      return (data as number) ?? 0;
    },

    async cancelStockCount(tenantId: string, countId: string): Promise<void> {
      const { error } = await supabase.rpc('cancel_stock_count', {
        p_tenant_id: tenantId,
        p_count_id: countId,
      });

      if (error) {
        if (error.message?.includes('COUNT_NOT_FOUND')) {
          throw new ServiceError('Inventaire introuvable', 'NOT_FOUND', error);
        }
        if (error.message?.includes('COUNT_NOT_OPEN')) {
          throw new ServiceError('Inventaire non ouvert', 'CONFLICT', error);
        }
        throw new ServiceError('Erreur annulation inventaire', 'INTERNAL', error);
      }
    },
  };
}

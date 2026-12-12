/**
 * Zod schemas for physical stock count operations.
 */

import { z } from 'zod';

export const openStockCountSchema = z.object({
  tenantId: z.string().uuid('ID tenant invalide'),
  reference: z.string().max(120, 'Référence trop longue (max 120 caractères)').optional(),
  ingredientIds: z
    .array(z.string().uuid('ID article en stock invalide'))
    .max(5000, "Trop d'articles en stock")
    .optional(),
});

export const saveStockCountLinesSchema = z.object({
  tenantId: z.string().uuid('ID tenant invalide'),
  countId: z.string().uuid('ID inventaire invalide'),
  lines: z
    .array(
      z.object({
        ingredient_id: z.string().uuid('ID article en stock invalide'),
        counted_qty: z
          .number()
          .finite('Quantite invalide')
          .nonnegative('La quantité ne peut pas être negative')
          .nullable(),
      }),
    )
    .max(5000, 'Trop de lignes'),
});

export const commitStockCountSchema = z.object({
  tenantId: z.string().uuid('ID tenant invalide'),
  countId: z.string().uuid('ID inventaire invalide'),
});

export const cancelStockCountSchema = z.object({
  tenantId: z.string().uuid('ID tenant invalide'),
  countId: z.string().uuid('ID inventaire invalide'),
});

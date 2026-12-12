import { z } from 'zod';

/**
 * `?type=` de GET /api/billing/export: ce que le proprietaire telecharge.
 * `?format=`: `csv` (le fichier, par defaut) ou `table` (les memes lignes en
 * JSON, dont le navigateur fait le PDF).
 */
export const dataExportQuerySchema = z.object({
  type: z.enum(['orders', 'menu']),
  format: z.enum(['csv', 'table']).default('csv'),
});

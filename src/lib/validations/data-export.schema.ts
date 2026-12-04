import { z } from 'zod';

/** `?type=` de GET /api/billing/export: ce que le proprietaire telecharge. */
export const dataExportQuerySchema = z.object({
  type: z.enum(['orders', 'menu']),
});

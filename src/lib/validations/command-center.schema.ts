import { z } from 'zod';

/** Fenetre la plus ancienne des chiffres du jour (hier compris, marge large). */
const MAX_WINDOW_MS = 40 * 24 * 60 * 60 * 1000;

const windowStart = z.iso
  .datetime({ offset: true })
  .refine((v) => Date.now() - Date.parse(v) <= MAX_WINDOW_MS, 'Fenetre trop ancienne');

/** Restaurants charges par la console (la page en charge 50 au plus). */
const tenantIds = z.array(z.string().uuid()).max(200);

/**
 * Corps de POST /api/admin/command-center. Chiffres: la borne est le debut de la
 * journee d'hier, calculee par le navigateur. Graphique: la periode seule, le
 * serveur calcule la fenetre et regroupe par jour.
 */
export const commandCenterQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('overview'), tenantIds, start: windowStart }),
  z.object({ kind: z.literal('chart'), tenantIds, period: z.enum(['90d', '30d', '7d']) }),
]);

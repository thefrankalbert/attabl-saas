import { z } from 'zod';

/**
 * Confirmation tapee avant une suppression de compte: le nom du restaurant
 * (proprietaire) ou le mot "supprimer" / "delete" (personnel). La comparaison
 * elle-meme est faite par le service (account-deletion.service.ts).
 */
export const accountDeletionSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .min(1, 'Confirmation requise')
    .max(254, 'Confirmation trop longue'),
});

/**
 * Corps de POST /api/mobile/account-deletion (application iOS).
 * `confirmation` est compare par le service: le nom exact du restaurant
 * (proprietaire, casse et espaces ignores), ou le mot "supprimer" ou "delete"
 * (personnel). `tenantSlug` designe le restaurant a fermer: seul le
 * proprietaire en a besoin, et le service verifie en base qu'il en est bien
 * proprietaire.
 */
export const mobileAccountDeletionSchema = accountDeletionSchema
  .extend({
    kind: z.enum(['owner', 'staff']),
    tenantSlug: z.string().trim().min(1).max(100).optional(),
    // Code de la reconfirmation Apple, exige pour effacer un compte lie a Apple.
    appleAuthorizationCode: z.string().min(1).max(2048).optional(),
  })
  .refine((d) => d.kind === 'staff' || Boolean(d.tenantSlug), {
    message: 'Restaurant requis',
    path: ['tenantSlug'],
  });

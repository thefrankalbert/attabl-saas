import { z } from 'zod';

/** D5: un serveur libere une commande QR "a valider" vers la cuisine. */
export const validateQrOrderSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
});

/** D5: renouveler le QR d'une table invalide l'ancien (version suivante). */
export const rotateTableQrSchema = z.object({
  tenantId: z.string().uuid(),
  tableId: z.string().uuid(),
});

/** D5: le proprietaire ou le gerant a telecharge ou imprime ses QR signes. */
export const markQrReprintedSchema = z.object({
  tenantId: z.string().uuid(),
});

/** D9: annuler un offert, avec un motif trace au journal d'audit. */
export const cancelCompSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  reason: z.string().trim().min(3, 'Motif trop court').max(500, 'Motif trop long'),
});

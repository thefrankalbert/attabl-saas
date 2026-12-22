import { z } from 'zod';

/**
 * Evenement de webhook Resend (format Standard Webhooks). Seuls les champs lus
 * sont decrits; le reste du corps est ignore. `to` est borne: un evenement
 * concerne un e-mail, et un e-mail d'ATTABL a peu de destinataires.
 */
export const resendWebhookEventSchema = z.object({
  type: z.string().min(1).max(100),
  data: z
    .object({
      // Champs de email.received: tolerants (.catch), un mail reel ne doit jamais
      // valoir un 400 a Resend (il relancerait en boucle).
      email_id: z.string().max(200).optional().catch(undefined),
      from: z.string().max(998).optional().catch(undefined),
      subject: z.string().max(5000).optional().catch(undefined),
      tags: z.record(z.string(), z.unknown()).optional().catch(undefined),
      to: z.array(z.string().max(998)).max(500).optional().catch(undefined),
      bounce: z
        .object({
          type: z.string().max(50).optional(),
        })
        .optional(),
    })
    .optional(),
});

export type ResendWebhookEvent = z.infer<typeof resendWebhookEventSchema>;

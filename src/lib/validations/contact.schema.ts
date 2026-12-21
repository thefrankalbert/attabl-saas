import { z } from 'zod';
import { CONTROLE, CONTROLE_SAUF_RETOURS, MSG_CONTROLE } from './beta-feedback.schema';

/**
 * Zod schemas for contact form validation.
 * Used in contact server action.
 *
 * `.trim()` passe AVANT `.min()`: un nom ou un message fait seulement
 * d'espaces compte pour vide et est refuse.
 *
 * Audit securite du 2026-12-13 (L4-B2): chaque champ est borne en longueur
 * et refuse les caracteres de controle. Le nom et l'etablissement entrent
 * dans le sujet du courriel: un retour a la ligne y est refuse. Le message
 * garde les retours a la ligne et la tabulation.
 */

export const CONTACT_MAX = {
  name: 100,
  email: 254,
  company: 120,
  date: 40,
  message: 4000,
} as const;

export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Le nom doit contenir au moins 2 caractères')
    .max(CONTACT_MAX.name, 'Le nom est trop long')
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE),
  email: z.string().trim().max(CONTACT_MAX.email, 'Email trop long').email('Email invalide'),
  company: z
    .string()
    .trim()
    .max(CONTACT_MAX.company, "Le nom de l'établissement est trop long")
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE)
    .optional(),
  date: z
    .string()
    .trim()
    .max(CONTACT_MAX.date, 'La date est trop longue')
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE)
    .optional(),
  message: z
    .string()
    .trim()
    .min(10, 'Le message doit contenir au moins 10 caractères')
    .max(CONTACT_MAX.message, 'Le message est trop long')
    .refine((v) => !CONTROLE_SAUF_RETOURS.test(v), MSG_CONTROLE),
});

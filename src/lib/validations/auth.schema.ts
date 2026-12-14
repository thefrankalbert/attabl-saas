import { z } from 'zod';
import { passwordSchema } from './common.schema';

/**
 * Zod schemas for authentication-related validation.
 * Used in the /api/signup route.
 */

export const signupSchema = z.object({
  restaurantName: z
    .string()
    .min(2, 'Le nom du restaurant doit contenir au moins 2 caractères')
    .max(100, 'Le nom du restaurant ne doit pas dépasser 100 caractères')
    .refine((name) => !/[<>]/.test(name), 'Le nom du restaurant ne peut pas contenir < ou >'),
  email: z.string().email('Email invalide'),
  password: passwordSchema,
  phone: z.string().max(20).optional(),
  plan: z
    .enum(['starter', 'pro', 'business'], {
      error: 'Plan inconnu : choisissez Starter, Pro ou Business',
    })
    .optional(),
});

export const resendConfirmationSchema = z.object({
  email: z.string().email('Email invalide'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('Email invalide'),
});

export const loginSchema = z.object({
  email: z.string().email('Email invalide'),
  password: z.string().min(1, 'Le mot de passe est requis').max(100),
  // Second jeton Turnstile, transmis au serveur Auth (jamais valide par l'application).
  captchaToken: z.string().max(2048).optional(),
});

/** Deverrouillage de l'ecran: le mot de passe et le jeton Turnstile (facultatif). */
export const unlockSchema = z.object({
  password: z.string().min(1, 'Le mot de passe est requis').max(100),
  captchaToken: z.string().max(2048).optional(),
});

export const resetPasswordSchema = z
  .object({
    // A-06: adresse du compte, retapee pour prouver que le lien est le sien.
    accountEmail: z.string().trim().email('Email invalide'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'La confirmation est requise'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Les mots de passe ne correspondent pas',
    path: ['confirmPassword'],
  });

/**
 * Mode activation (client cree par la console super admin): pas d'adresse a
 * retaper, le serveur exige alors le marqueur d'activation (decision D3).
 */
export const activationPasswordSchema = z
  .object({
    // Meme forme que resetPasswordSchema (un seul formulaire), valeur ignoree.
    accountEmail: z.string(),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'La confirmation est requise'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Les mots de passe ne correspondent pas',
    path: ['confirmPassword'],
  });

/**
 * Corps du POST /api/reset-password (la confirmation du mot de passe reste cote
 * formulaire). L'adresse est facultative ICI seulement: la route l'exige des
 * qu'il n'y a pas de marqueur d'activation.
 */
export const resetPasswordSubmitSchema = z.object({
  accountEmail: z.string().trim().email('Email invalide').optional(),
  password: passwordSchema,
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

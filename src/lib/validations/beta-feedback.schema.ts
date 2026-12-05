import { z } from 'zod';

/**
 * Retours des testeurs de la beta (formulaire public /beta/retours).
 *
 * Les listes de valeurs sont la source unique : la table `beta_feedback` porte
 * les memes CHECK, le formulaire et la page d'administration lisent ces
 * constantes. Toute valeur ajoutee ici doit l'etre aussi dans une migration.
 */

export const TYPES_COMMERCE = ['restaurant', 'hotel', 'bar_cafe', 'boulangerie', 'autre'] as const;
export const APPAREILS = ['iphone', 'android', 'ordinateur', 'tablette'] as const;
export const TYPES_RETOUR = ['bug', 'difficulte', 'idee', 'question'] as const;
export const GRAVITES = ['bloquant', 'genant', 'mineur'] as const;
export const STATUTS_RETOUR = ['nouveau', 'en_cours', 'traite', 'ecarte'] as const;

export type TypeCommerce = (typeof TYPES_COMMERCE)[number];
export type Appareil = (typeof APPAREILS)[number];
export type TypeRetour = (typeof TYPES_RETOUR)[number];
export type Gravite = (typeof GRAVITES)[number];
export type StatutRetour = (typeof STATUTS_RETOUR)[number];

/** Caracteres de controle interdits (retour a la ligne compris) dans les champs courts. */
// U+0080-U+009F aussi : la base refuse [[:cntrl:]], qui les couvre en UTF-8.
const CONTROLE = /[\u0000-\u001F\u007F-\u009F]/;
/** Pour la description : tout controle sauf \n, \r et tabulation. */
const CONTROLE_SAUF_RETOURS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const MSG_CONTROLE = 'Ce champ contient un caractere non autorise.';

/** Un champ facultatif vide ("" ou espaces) devient `undefined`. */
const texteFacultatif = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((v) => (v ? v : undefined));

export const betaFeedbackSchema = z
  .object({
    prenom: z
      .string()
      .trim()
      .min(1, 'Dites-nous votre prenom.')
      .max(60, 'Votre prenom est un peu long (60 caracteres maximum).')
      .refine((v) => !CONTROLE.test(v), MSG_CONTROLE),
    typeCommerce: z.enum(TYPES_COMMERCE, { message: 'Choisissez votre type de commerce.' }),
    appareil: z.enum(APPAREILS, { message: 'Sur quel appareil avez-vous teste ?' }),
    typeRetour: z.enum(TYPES_RETOUR, { message: 'Choisissez le type de retour.' }),
    ecran: texteFacultatif(120, 'Restez court pour l ecran (120 caracteres maximum).').refine(
      (v) => v === undefined || !CONTROLE.test(v),
      MSG_CONTROLE,
    ),
    description: z
      .string()
      .trim()
      .min(10, 'Racontez-nous un peu plus (10 caracteres minimum).')
      .max(4000, 'Votre message depasse 4000 caracteres.')
      .refine((v) => !CONTROLE_SAUF_RETOURS.test(v), MSG_CONTROLE),
    gravite: z.enum(GRAVITES, { message: 'Dites-nous a quel point ca vous gene.' }),
    recontact: z.boolean(),
    // Facultatif meme quand le recontact est coche : choix assume, le testeur est
    // deja dans le groupe WhatsApp de la beta et on peut le joindre la-bas.
    // L'indicatif (+) est exige (meme regle que la base) : le lien wa.me en a besoin.
    whatsapp: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : undefined)),
  })
  // Le numero n'est controle que si le recontact est coche : un numero invalide
  // saisi puis case decochee ne doit pas bloquer l'envoi sur un champ cache.
  .superRefine((d, ctx) => {
    if (d.recontact && d.whatsapp !== undefined && !/^\+[0-9][0-9 ]{5,19}$/.test(d.whatsapp)) {
      ctx.addIssue({
        code: 'custom',
        path: ['whatsapp'],
        message: 'Numero invalide. Exemple : +226 70 00 00 00',
      });
    }
  })
  // Un numero sans accord de recontact n'est pas garde (la base le refuse aussi).
  .transform((d) => ({ ...d, whatsapp: d.recontact ? d.whatsapp : undefined }));

/** Ce que le formulaire saisit (avant transformation). */
export type BetaFeedbackFormValues = z.input<typeof betaFeedbackSchema>;
/** Ce que le serveur enregistre (apres transformation). */
export type BetaFeedbackInput = z.output<typeof betaFeedbackSchema>;

export const betaFeedbackUpdateSchema = z.object({
  id: z.string().uuid('Identifiant invalide.'),
  statut: z.enum(STATUTS_RETOUR, { message: 'Statut invalide.' }),
  noteInterne: z
    .string()
    .trim()
    .max(4000, 'La note depasse 4000 caracteres.')
    .optional()
    .transform((v) => (v ? v : null)),
});

export type BetaFeedbackUpdateInput = z.output<typeof betaFeedbackUpdateSchema>;

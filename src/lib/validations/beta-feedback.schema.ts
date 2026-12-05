import { z } from 'zod';

/**
 * Retours des testeurs de la beta (page publique /beta/retours), deux sortes :
 * - `experience` : le testeur raconte comment s'est passe son essai (note,
 *   fonctions testees, ce qui plait, ce qui coince, blocage eventuel) ;
 * - `fonctionnalite` : le testeur propose une nouvelle fonctionnalite.
 *
 * Les listes de valeurs sont la source unique : la table `beta_feedback` porte
 * les memes CHECK, le formulaire et la console lisent ces constantes. Toute
 * valeur ajoutee ici doit l'etre aussi dans une migration.
 */

export const TYPES_COMMERCE = ['restaurant', 'hotel', 'bar_cafe', 'boulangerie', 'autre'] as const;
export const APPAREILS = ['iphone', 'android', 'ordinateur', 'tablette'] as const;
export const FONCTIONS = [
  'menu_qr',
  'commandes',
  'caisse',
  'cuisine',
  'stock',
  'rapports',
  'equipe',
  'reglages',
] as const;
export const GRAVITES = ['bloquant', 'genant', 'mineur'] as const;
export const IMPORTANCES = ['indispensable', 'utile', 'bonus'] as const;
export const STATUTS_RETOUR = ['nouveau', 'en_cours', 'traite', 'ecarte'] as const;

export type TypeRetour = 'experience' | 'fonctionnalite';
export type TypeCommerce = (typeof TYPES_COMMERCE)[number];
export type Appareil = (typeof APPAREILS)[number];
export type Fonction = (typeof FONCTIONS)[number];
export type Gravite = (typeof GRAVITES)[number];
export type Importance = (typeof IMPORTANCES)[number];
export type StatutRetour = (typeof STATUTS_RETOUR)[number];

// U+0080-U+009F aussi : la base refuse [[:cntrl:]], qui les couvre en UTF-8.
/** Champs courts : aucun caractere de controle, retour a la ligne compris. */
const CONTROLE = /[\u0000-\u001F\u007F-\u009F]/;
/** Textes longs : tout controle sauf \n, \r et tabulation. */
const CONTROLE_SAUF_RETOURS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const MSG_CONTROLE = 'Ce champ contient un caractere non autorise.';
const WHATSAPP = /^\+[0-9][0-9 ]{5,19}$/;

/** Texte court facultatif : vide ("" ou espaces) devient `undefined`. */
const courtFacultatif = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Texte long facultatif (retours a la ligne permis). */
const longFacultatif = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .refine((v) => !CONTROLE_SAUF_RETOURS.test(v), MSG_CONTROLE)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Ce que les deux sortes de retour demandent a la fin : qui, et comment repondre. */
const contact = {
  prenom: z
    .string()
    .trim()
    .min(1, 'Dites-nous votre prenom.')
    .max(60, 'Votre prenom est un peu long (60 caracteres maximum).')
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE),
  typeCommerce: z.enum(TYPES_COMMERCE, { message: 'Choisissez votre activite.' }),
  recontact: z.boolean(),
  // Facultatif meme quand le recontact est coche : choix assume, le testeur est
  // deja dans le groupe WhatsApp de la beta et on peut le joindre la-bas.
  whatsapp: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined)),
};

const experienceSchema = z.object({
  typeRetour: z.literal('experience'),
  noteGlobale: z
    .number({ message: 'Choisissez une note.' })
    .int()
    .min(1, 'Choisissez une note.')
    .max(5, 'Choisissez une note.'),
  fonctionsTestees: z
    .array(z.enum(FONCTIONS))
    .max(FONCTIONS.length)
    .transform((v) => Array.from(new Set(v))),
  appareil: z.enum(APPAREILS, { message: 'Sur quel appareil avez-vous teste ?' }),
  ceQuiPlait: longFacultatif(2000, 'Votre message depasse 2000 caracteres.'),
  ceQuiCoince: longFacultatif(2000, 'Votre message depasse 2000 caracteres.'),
  // Absente = aucun blocage rencontre.
  gravite: z.enum(GRAVITES).optional(),
  ecran: courtFacultatif(120, 'Restez court (120 caracteres maximum).'),
  ...contact,
});

const fonctionnaliteSchema = z.object({
  typeRetour: z.literal('fonctionnalite'),
  titre: z
    .string()
    .trim()
    // Longueur comptee en caracteres reels (points de code), comme char_length en base :
    // un emoji compte pour un, pas pour deux.
    .refine((v) => [...v].length >= 3, 'Donnez un titre a votre idee.')
    .refine((v) => [...v].length <= 120, 'Restez court (120 caracteres maximum).')
    .refine((v) => !CONTROLE.test(v), MSG_CONTROLE),
  description: z
    .string()
    .trim()
    .refine((v) => [...v].length >= 10, 'Racontez-nous un peu plus (10 caracteres minimum).')
    .refine((v) => [...v].length <= 4000, 'Votre message depasse 4000 caracteres.')
    .refine((v) => !CONTROLE_SAUF_RETOURS.test(v), MSG_CONTROLE),
  importance: z.enum(IMPORTANCES, { message: 'Dites-nous a quel point ca vous aiderait.' }),
  ...contact,
});

/** Le numero n'est controle que si le recontact est coche : un numero invalide
 * saisi puis case decochee ne doit pas bloquer l'envoi sur un champ cache. */
function controleWhatsapp(
  d: { recontact: boolean; whatsapp?: string | undefined },
  ctx: z.RefinementCtx,
): void {
  if (d.recontact && d.whatsapp !== undefined && !WHATSAPP.test(d.whatsapp)) {
    ctx.addIssue({
      code: 'custom',
      path: ['whatsapp'],
      message: 'Numero invalide. Exemple : +226 70 00 00 00',
    });
  }
}

export const betaFeedbackSchema = z
  .discriminatedUnion('typeRetour', [experienceSchema, fonctionnaliteSchema])
  .superRefine(controleWhatsapp)
  // Un numero sans accord de recontact n'est pas garde (la base le refuse aussi).
  .transform((d) => ({ ...d, whatsapp: d.recontact ? d.whatsapp : undefined }));

/** Ce que le formulaire saisit (avant transformation). */
export type BetaFeedbackFormValues = z.input<typeof betaFeedbackSchema>;
export type ExperienceFormValues = z.input<typeof experienceSchema>;
export type FonctionnaliteFormValues = z.input<typeof fonctionnaliteSchema>;
/** Ce que le serveur enregistre (apres transformation). */
export type BetaFeedbackInput = z.output<typeof betaFeedbackSchema>;

/**
 * Schemas par sorte, pour le formulaire (resolver react-hook-form), avec le meme
 * controle du numero que le serveur pour l'afficher sous le champ. Le serveur
 * valide toujours avec `betaFeedbackSchema`.
 */
export const experienceFormSchema = experienceSchema.superRefine(controleWhatsapp);
export const fonctionnaliteFormSchema = fonctionnaliteSchema.superRefine(controleWhatsapp);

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

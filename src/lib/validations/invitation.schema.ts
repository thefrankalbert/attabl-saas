import { z } from 'zod';
import { passwordSchema } from './common.schema';
import { PERMISSION_CODES, STAFF_POSTES } from '@/types/permission.types';
import { INVITATION_TOKEN_PATTERN } from '@/lib/invitation-token';

/**
 * Postes d'un membre : au moins un, sans doublon, jamais `owner` (le
 * proprietaire n'est ni invitable ni attribuable ; la base le refuse aussi).
 */
export const postesSchema = z
  .array(
    z.enum(STAFF_POSTES, { error: 'Poste invalide (le propriétaire ne peut pas être attribué)' }),
  )
  .min(1, 'Choisissez au moins un poste')
  .max(STAFF_POSTES.length)
  .refine((postes) => new Set(postes).size === postes.length, { message: 'Poste en double' });

/** Reglage par personne : cles limitees aux 22 codes du catalogue. */
export const permissionOverridesSchema = z.partialRecord(z.enum(PERMISSION_CODES), z.boolean());

export const createInvitationSchema = z.object({
  // trim + lowercase: l'adresse est la cle de resolution du compte existant a
  // l'acceptation (.eq() est sensible a la casse en Postgres) ET la cle du
  // garde anti-doublon des invitations pending, qui se contournait en changeant
  // simplement la casse.
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Adresse email invalide')
    .max(255, "L'email ne doit pas dépasser 255 caractères"),
  postes: postesSchema,
  // Une cle libre finissait telle quelle dans la ligne du membre a l'acceptation.
  permission_overrides: permissionOverridesSchema.optional(),
});

// Accept: deux parcours derriere le meme jeton.
//  - nouvel employe (aucun compte): full_name + password sont indispensables,
//    et c'est acceptInvitation() qui les exige (ServiceError VALIDATION);
//  - titulaire d'un compte existant: ces deux champs sont IGNORES par le
//    service, qui exige a la place la session du titulaire. Les rendre
//    obligatoires ici forcait a saisir un mot de passe sans effet - un
//    mensonge d'interface - et rendait impossible l'adhesion par simple
//    session. Ils sont donc optionnels, bornes quand ils sont fournis.
// Le risque d'origine (appel vide au montage de la page qui brulait un jeton
// de rate-limit) est couvert autrement: la page utilise maintenant
// POST /api/invitations/validate pour sa verification au montage.
const tokenSchema = z.string().regex(INVITATION_TOKEN_PATTERN, 'Token invalide');

/**
 * Numero de telephone de CONTACT (lot 4) : jamais un identifiant de connexion.
 * Espaces, points, tirets et parentheses sont retires ; il reste un `+`
 * facultatif et 8 a 15 chiffres. Aucun indicatif n'est devine : "70123456"
 * reste tel quel. Une chaine vide vaut "pas de numéro".
 */
export const contactPhoneSchema = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const compact = value.replace(/[\s.()-]/g, '');
    return compact === '' ? undefined : compact;
  },
  z
    .string()
    .regex(/^\+?[0-9]{8,15}$/, 'Numéro invalide : 8 à 15 chiffres, indicatif facultatif')
    .optional(),
);

export const acceptInvitationSchema = z.object({
  token: tokenSchema,
  full_name: z.string().min(2, 'Le nom doit contenir au moins 2 caractères').max(100).optional(),
  password: passwordSchema.optional(),
  // Jeton Turnstile du formulaire, transmis tel quel au serveur Auth (l'application
  // ne le valide pas: la connexion automatique est le seul appel qui l'exige).
  captchaToken: z.string().max(2048).optional(),
});

// Verification au montage de la page (lecture seule, aucun compte cree). Sans
// jeton, la route lit le cookie signe du parcours Google.
export const validateInvitationSchema = z.object({
  token: tokenSchema.optional(),
});

/** Prenom prevu de l'employe, pour le reconnaitre dans la liste (facultatif). */
const firstNameSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).max(60, 'Le prénom ne doit pas dépasser 60 caractères').optional(),
);

/** Creation d'une invitation par lien (WhatsApp) : pas d'adresse. */
export const createLinkInvitationSchema = z.object({
  postes: postesSchema,
  first_name: firstNameSchema,
  permission_overrides: permissionOverridesSchema.optional(),
});

/** Le porteur du lien demande son acces par e-mail (conversion du lien). */
export const linkToEmailSchema = z.object({
  token: tokenSchema,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Adresse email invalide')
    .max(255, "L'email ne doit pas dépasser 255 caractères"),
  phone: contactPhoneSchema,
});

/** Jeton du lien ou du parcours Google : POST /api/invitations/intent. */
export const inviteIntentSchema = z.object({
  token: tokenSchema,
});

/**
 * Acceptation par la session (Google, deja connecte). Le jeton vient du
 * fragment de l'adresse ; a defaut, la route lit le cookie signe.
 */
export const acceptLinkSchema = z.object({
  token: tokenSchema.optional(),
  phone: contactPhoneSchema,
});

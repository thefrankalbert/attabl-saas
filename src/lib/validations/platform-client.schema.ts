import { z } from 'zod';
import { countryIsoCode, normalizeCountry } from '@/lib/timezones';

/**
 * Creation d'un client par la console super admin (le gerant choisit son mot
 * de passe lui-meme, par un lien d'activation).
 *
 * Pays du marche cible et devise proposee par defaut (modifiable), partages avec
 * l'inscription (DetailsSection). Le nom est
 * ecrit tel quel dans `tenants.country`, comme le saisit l'onboarding; le fuseau
 * en est deduit par `resolveTenantTimezone`.
 */
export const CLIENT_COUNTRIES = [
  { name: 'Burkina Faso', currency: 'XOF' },
  { name: "Côte d'Ivoire", currency: 'XOF' },
  { name: 'Sénégal', currency: 'XOF' },
  { name: 'Mali', currency: 'XOF' },
  { name: 'Niger', currency: 'XOF' },
  { name: 'Togo', currency: 'XOF' },
  { name: 'Bénin', currency: 'XOF' },
  { name: 'Cameroun', currency: 'XAF' },
  { name: 'Gabon', currency: 'XAF' },
  { name: 'Tchad', currency: 'XAF' },
  // "Congo" seul designe deux pays : le nom complet leve le doute.
  { name: 'Congo-Brazzaville', currency: 'XAF' },
] as const;

const COUNTRY_NAMES = CLIENT_COUNTRIES.map((c) => c.name) as [
  (typeof CLIENT_COUNTRIES)[number]['name'],
  ...(typeof CLIENT_COUNTRIES)[number]['name'][],
];

/** Meme enum que l'onboarding et tenant.schema.ts (devises que money.ts sait traiter). */
export const CLIENT_CURRENCIES = ['XAF', 'XOF', 'EUR', 'USD'] as const;

/** Enterprise reste sur devis, hors formulaire (decision D6). */
export const CLIENT_PLANS = ['starter', 'pro', 'business'] as const;

export function defaultCurrencyFor(country: string): (typeof CLIENT_CURRENCIES)[number] {
  return CLIENT_COUNTRIES.find((c) => c.name === country)?.currency ?? 'XOF';
}

/**
 * Le pays de la liste qui correspond a une saisie libre (accents, casse, anglais).
 * "Congo" seul designe deux pays : il reste une saisie libre.
 */
export function findClientCountry(raw: string): (typeof CLIENT_COUNTRIES)[number] | undefined {
  if (raw.trim().toUpperCase() === 'CONGO') return undefined;
  const code = normalizeCountry(raw);
  return CLIENT_COUNTRIES.find((c) => normalizeCountry(c.name) === code);
}

/**
 * Pays proposes dans les Reglages : ceux de l'inscription, puis les autres dont
 * l'application connait le fuseau (`COUNTRY_TZ`). Un nom hors de cette liste
 * donnait des heures fausses et tous les moyens de paiement.
 */
export const SETTINGS_COUNTRIES: readonly string[] = [
  ...CLIENT_COUNTRIES.map((c) => c.name),
  'Belgique',
  'Burundi',
  'Canada',
  'Centrafrique',
  'Congo-Kinshasa',
  'États-Unis',
  'France',
  'Ghana',
  'Guinée',
  'Guinée équatoriale',
  'Kenya',
  'Luxembourg',
  'Mauritanie',
  'Nigeria',
  'Ouganda',
  'Rwanda',
  'Suisse',
  'Tanzanie',
];

/** Le nom de la liste qui correspond a un pays enregistre, ou rien s'il n'est pas reconnu. */
export function findSettingsCountry(raw: string | null | undefined): string | undefined {
  const code = countryIsoCode(raw);
  return code && SETTINGS_COUNTRIES.find((name) => normalizeCountry(name) === code);
}

const noTags = (v: string) => !/[<>]/.test(v);

export const createClientSchema = z.object({
  restaurantName: z
    .string()
    .trim()
    .min(2, 'Le nom du restaurant doit contenir au moins 2 caractères')
    .max(80, 'Le nom du restaurant ne doit pas dépasser 80 caractères')
    .refine(noTags, 'Le nom du restaurant ne peut pas contenir < ou >'),
  ownerName: z
    .string()
    .trim()
    .min(2, 'Le nom du gérant doit contenir au moins 2 caractères')
    .max(80, 'Le nom du gérant ne doit pas dépasser 80 caractères')
    .refine(noTags, 'Le nom du gérant ne peut pas contenir < ou >'),
  email: z.string().trim().toLowerCase().max(254).email('Adresse e-mail invalide'),
  phone: z
    .string()
    .trim()
    .max(20, 'Numéro trop long')
    .regex(/^$|^\+?[0-9 ().-]{6,20}$/, 'Numéro invalide')
    .optional(),
  country: z.enum(COUNTRY_NAMES, { error: 'Pays non proposé' }),
  city: z
    .string()
    .trim()
    .min(2, 'Indiquez la ville')
    .max(80, 'Nom de ville trop long')
    .refine(noTags, 'La ville ne peut pas contenir < ou >'),
  currency: z.enum(CLIENT_CURRENCIES, { error: 'Devise inconnue' }),
  plan: z.enum(CLIENT_PLANS, { error: 'Formule inconnue' }),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;
/** Valeurs du formulaire avant validation (le telephone peut rester vide). */
export type CreateClientFormValues = z.input<typeof createClientSchema>;

/** Corps du POST /api/activation. */
export const activationSubmitSchema = z.object({
  token: z.string().min(20).max(2048),
});

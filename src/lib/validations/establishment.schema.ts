import { z } from 'zod';
import { ONBOARDING_ESTABLISHMENT_TYPES, TEAM_SIZES } from '@/lib/establishment-types';

/**
 * Types proposes a l'onboarding (9). Les types historiques (retail, boutique,
 * pharmacy, salon) ne s'y choisissent plus : Reglages les garde en chaine
 * libre bornee (tenant.schema.ts), pour qu'un restaurant historique enregistre
 * ses reglages sans changer de type.
 */
export const establishmentTypeSchema = z.enum(ONBOARDING_ESTABLISHMENT_TYPES);

/** Taille de l'equipe, proprietaire compris. Meme liste que la contrainte en base. */
export const teamSizeSchema = z.enum(TEAM_SIZES);

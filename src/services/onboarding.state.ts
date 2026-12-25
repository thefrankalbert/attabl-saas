import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { resolveDraftCountry } from '@/lib/onboarding/draft-country';
import { establishmentTypeSchema, teamSizeSchema } from '@/lib/validations/establishment.schema';
import { parseEstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import type { OnboardingDraft, OnboardingState } from './onboarding.types';

/**
 * Retrieves the onboarding state of ONE tenant.
 *
 * The tenant is chosen by the caller (`resolveSessionAdminUser`, scoped to the
 * session user). This function used to re-pick the tenant on its own from the
 * user id: two copies of the same choice that could disagree, so the screen
 * could show restaurant B while the saves went to restaurant C.
 *
 * Merges tenant columns with the saved draft (draft wins: it is the complete
 * snapshot of what the user typed).
 */
export async function getOnboardingState(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<OnboardingState> {
  // Client recu (session) : le proprietaire lit sa ligne meme avant la double
  // authentification (politique "Membres: leurs restaurants avant double
  // authentification", 20261124210700) et ces colonnes sont lisibles par
  // `authenticated` (20261109100356, 20261205170000 pour taille_equipe).
  const { data: tenant, error: tenantError } = await supabase
    .from('tenants')
    .select(
      'id, slug, name, establishment_type, taille_equipe, address, city, country, phone, table_count, logo_url, primary_color, secondary_color, description, currency, default_locale, establishment_details, onboarding_completed, subscription_status, freeze_reason',
    )
    .eq('id', tenantId)
    .maybeSingle();

  if (tenantError) {
    throw new ServiceError('Lecture du restaurant impossible', 'INTERNAL', tenantError);
  }
  if (!tenant) {
    throw new ServiceError('Tenant non trouvé', 'NOT_FOUND');
  }

  const { data: progress, error: progressError } = await supabase
    .from('onboarding_progress')
    .select('step, completed, draft')
    .eq('tenant_id', tenant.id)
    .maybeSingle();

  // A failed read must not look like "no progress": that would send the user
  // back to the welcome screen with empty fields, and the next auto-save would
  // overwrite the real draft with them.
  if (progressError) {
    throw new ServiceError('Lecture de la progression impossible', 'INTERNAL', progressError);
  }

  const completed = !!tenant.onboarding_completed;

  // Before the onboarding is finished, `currency` and `country` still hold the
  // DATABASE defaults (XAF / Cameroun), not a choice of the user: anything the
  // user typed lives in the draft. They are never proposed: the screen asks for
  // the country, and the currency follows it.
  // Once finished, the columns ARE the user's choice and are returned as is.
  const details = parseEstablishmentDetails(tenant.establishment_details);
  const teamSize = teamSizeSchema.safeParse(tenant.taille_equipe);
  const baseData: OnboardingDraft = {
    establishmentType: tenant.establishment_type || 'restaurant',
    ...(teamSize.success && { teamSize: teamSize.data }),
    address: tenant.address || '',
    city: tenant.city || '',
    country: completed ? tenant.country || '' : '',
    phone: tenant.phone || '',
    tableCount: tenant.table_count || 10,
    currency: completed ? tenant.currency || '' : '',
    ...(tenant.default_locale ? { language: tenant.default_locale } : {}),
    ...details,
    tableConfigMode: 'skip',
    tableZones: [],
    logoUrl: tenant.logo_url || '',
    primaryColor: tenant.primary_color || '#CCFF00',
    secondaryColor: tenant.secondary_color || '#000000',
    description: tenant.description || '',
  };

  // Draft takes priority for every field it contains.
  // The draft is an untyped jsonb: a type or team size outside the lists is
  // dropped, so the validated column value stays.
  const {
    establishmentType: draftType,
    teamSize: draftTeamSize,
    ...draftRest
  } = (progress?.draft as OnboardingDraft | null) || {};
  const draft: OnboardingDraft = {
    ...draftRest,
    ...(establishmentTypeSchema.safeParse(draftType).success && { establishmentType: draftType }),
    ...(teamSizeSchema.safeParse(draftTeamSize).success && { teamSize: draftTeamSize }),
  };
  const mergedData: OnboardingDraft = {
    ...baseData,
    ...draft,
    // Une devise autre que le defaut de la base (XAF) avant le lancement prouve un
    // choix, fait dans la console ou les Parametres : le brouillon est garde.
    ...(!completed && (tenant.currency ?? 'XAF') === 'XAF' && resolveDraftCountry(draft)),
  };

  return {
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantName: draft.tenantName || tenant.name,
    // No progress row => brand-new tenant => start at the welcome screen (step 0).
    step: progress?.step ?? 0,
    // The tenant flag alone, like the save/complete routes and the admin
    // layout: two sources could disagree and bounce the user between the
    // onboarding and the "resume" dialog.
    completed,
    needsSubscription:
      tenant.subscription_status === 'frozen' && tenant.freeze_reason === 'trial_expired',
    data: mergedData,
  };
}

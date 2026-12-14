import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

/** Postgres `undefined_table` et son equivalent PostgREST : migration pas encore appliquee. */
const MISSING_TABLE_CODES = ['42P01', 'PGRST205'];

/**
 * Garde des routes Stripe (checkout, checkout integre, changement de plan) : un
 * restaurant deja paye par Orange Money pour la periode en cours ne doit pas
 * ouvrir un abonnement par carte, sinon il paierait deux fois la meme periode.
 * Une periode enregistree a la main (operator = 'manual') compte aussi. Le sens
 * inverse est tenu par `mm_apply_payment` et `manual_activate_subscription`
 * (abonnement Stripe vivant -> refus). Renvoie la reponse de refus, ou `null` si la voie est
 * libre. Echec de lecture : refus 503, jamais de caisse ouverte dans le doute.
 */
export async function refuseIfPaidByOrangeMoney(
  tenantId: string,
  now: Date = new Date(),
): Promise<NextResponse | null> {
  const { data, error } = await createAdminClient()
    .from('subscription_mm_payments')
    .select('id, operator')
    .eq('tenant_id', tenantId)
    .eq('status', 'applied')
    .gt('period_end', now.toISOString())
    .limit(1);
  if (error) {
    if (MISSING_TABLE_CODES.includes((error as { code?: string }).code ?? '')) return null;
    logger.error('Garde Orange Money: lecture impossible', error, { tenantId });
    return NextResponse.json(
      { error: "Vérification de l'abonnement impossible. Réessayez dans un instant." },
      { status: 503 },
    );
  }
  if (!data || data.length === 0) return null;
  // Periode enregistree a la main par ATTABL : le restaurant ne peut pas la
  // renouveler seul, le message le renvoie vers ATTABL.
  const manual = data.some((row: { operator?: string }) => row.operator === 'manual');
  return NextResponse.json(
    {
      error: manual
        ? 'Votre abonnement a été enregistré par ATTABL. Pour le prolonger ou changer de formule, contactez ATTABL : support@attabl.com.'
        : 'Ce restaurant est déjà abonné par Orange Money. Renouvelez depuis la page Abonnement.',
      code: manual ? 'MANUAL_SUBSCRIPTION_ACTIVE' : 'EXISTING_ORANGE_MONEY_SUBSCRIPTION',
    },
    { status: 409 },
  );
}

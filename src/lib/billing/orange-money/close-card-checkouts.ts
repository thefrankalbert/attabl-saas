import { createAdminClient } from '@/lib/supabase/admin';
import { stripe } from '@/lib/stripe/server';
import { logger } from '@/lib/logger';
import { expireOtherOpenCheckouts } from '@/lib/billing/expire-open-checkouts';
import { getTenantBillingIds } from '@/lib/billing/tenant-billing-ids';

/**
 * Un abonnement vient d'etre paye par Orange Money : les sessions de paiement
 * par carte encore ouvertes pour ce restaurant (payables 24 h) sont fermees,
 * sinon la meme periode pourrait etre payee une seconde fois par carte.
 * Recherche par client Stripe ET par l'adresse de la personne qui a declare
 * le paiement (avant le premier paiement par carte, seule l'adresse existe).
 * Au mieux : un echec est journalise, jamais propage (le paiement est acquis).
 */
export async function closeCardCheckoutsAfterOrangeMoney(tenantId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const billing = await getTenantBillingIds(tenantId);
    const { data: last } = await admin
      .from('subscription_mm_payments')
      .select('declared_by')
      .eq('tenant_id', tenantId)
      .eq('status', 'applied')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    let email: string | null = null;
    if (last?.declared_by) {
      const { data } = await admin.auth.admin.getUserById(last.declared_by as string);
      email = data.user?.email ?? null;
    }
    await expireOtherOpenCheckouts(stripe, {
      tenantId,
      customerId: billing?.stripe_customer_id ?? null,
      email,
    });
  } catch (err) {
    logger.warn('Orange Money: sessions carte non fermees', {
      tenantId,
      raison: err instanceof Error ? err.message : String(err),
    });
  }
}

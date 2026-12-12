import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { clearDeadStripeSubscription } from '@/lib/billing/orange-money/clear-dead-stripe';
import { closeCardCheckoutsAfterOrangeMoney } from '@/lib/billing/orange-money/close-card-checkouts';
import { tenantConfigTag } from '@/lib/cache-tags';
import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { resolveLiveMember } from '@/lib/auth/resolve-admin-permission';
import { verifyOrigin } from '@/lib/csrf';
import { logger } from '@/lib/logger';
import { getClientIp, mobileMoneyDeclareLimiter } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { mobileMoneyDeclareSchema } from '@/lib/validations/sms-gateway.schema';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { createMobileMoneySubscriptionService } from '@/services/mobile-money-subscription.service';

/**
 * Le restaurant declare son paiement d'abonnement Orange Money (numero de
 * transaction du SMS). Le rapprochement avec le SMS recu par ATTABL est
 * automatique ; le montant attendu est fixe par le serveur.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const originErr = verifyOrigin(request);
  if (originErr) return originErr;

  const { success } = await mobileMoneyDeclareLimiter.check(getClientIp(request));
  if (!success) {
    return NextResponse.json(
      { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corps de requête invalide.' }, { status: 400 });
  }
  const parsed = mobileMoneyDeclareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Données invalides.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié.' }, { status: 401 });
  if (!(await isMfaSatisfied(supabase, user))) {
    return NextResponse.json(
      { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
      { status: 403 },
    );
  }

  const tenantSlug = readTenantSlug(request.headers).slug;
  if (!tenantSlug) {
    return NextResponse.json({ error: 'Contexte restaurant manquant' }, { status: 400 });
  }
  const { data: tenant } = await supabase
    .from('tenants')
    .select('id')
    .eq('slug', tenantSlug)
    .maybeSingle();
  if (!tenant) return NextResponse.json({ error: 'Restaurant introuvable.' }, { status: 404 });

  const member = await resolveLiveMember(supabase, user.id, tenant.id);
  if (!member || member.levels['billing.manage'] !== 'full') {
    return NextResponse.json(
      { error: "Seul le propriétaire peut payer l'abonnement." },
      { status: 403 },
    );
  }

  try {
    // Ancien client carte : l'identifiant d'un abonnement Stripe mort enverrait
    // le paiement en revue sans issue. Vivant ou Stripe injoignable : conserve.
    await clearDeadStripeSubscription(tenant.id);
    const result = await createMobileMoneySubscriptionService(createAdminClient()).declare(
      tenant.id,
      user.id,
      parsed.data,
      new Date(),
    );
    logger.info('Abonnement Orange Money: declaration', {
      tenantId: tenant.id,
      status: result.status,
    });
    // Abonnement prolonge ou degele : la configuration en cache est perimee.
    if (result.status === 'applied') {
      revalidateTag(tenantConfigTag(tenantSlug), { expire: 0 });
      await closeCardCheckoutsAfterOrangeMoney(tenant.id);
    }
    return NextResponse.json({ data: result });
  } catch (err) {
    if (err instanceof ServiceError) {
      return NextResponse.json({ error: err.message }, { status: serviceErrorToStatus(err.code) });
    }
    logger.error('Abonnement Orange Money: declaration impossible', err, { tenantId: tenant.id });
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

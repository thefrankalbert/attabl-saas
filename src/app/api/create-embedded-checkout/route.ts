import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import Stripe from 'stripe';
import { stripe, getStripePriceId } from '@/lib/stripe/server';
import { logger } from '@/lib/logger';
import { checkoutBodySchema } from '@/lib/validations/checkout.schema';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { refuseIfPaidByOrangeMoney } from '@/lib/billing/orange-money/guard';
import { withStripeBreaker } from '@/lib/stripe/circuit-breaker';
import { resolveCheckoutTenant } from '@/lib/billing/checkout-tenant';
import { resolveTenantTimezone } from '@/lib/timezones';
import { classifyExistingSubscription } from '@/lib/billing/existing-subscription';
import {
  clearStaleSubscriptionId,
  retrieveStripeSubscriptionStatus,
} from '@/lib/billing/stale-subscription';
import { toCheckoutApiError } from '@/lib/stripe/checkout-errors';
import type { SubscriptionPlan, BillingInterval } from '@/types/billing';
import { expireOtherOpenCheckouts } from '@/lib/billing/expire-open-checkouts';
import { refuseIfCardPaymentClosed } from '@/lib/stripe/card-payment';

type SelfServicePlan = Exclude<SubscriptionPlan, 'enterprise'>;

function resolvePriceId(plan: SelfServicePlan, billingInterval: BillingInterval): string {
  try {
    return getStripePriceId(plan, billingInterval);
  } catch (configError) {
    logger.error('Embedded checkout: missing Stripe price configuration', configError, {
      plan,
      billingInterval,
    });
    throw configError;
  }
}

function buildTrialDays(tenantData: {
  subscription_status: string | null;
  trial_ends_at: string | null;
}): number | undefined {
  if (tenantData.subscription_status !== 'trial' || !tenantData.trial_ends_at) {
    return undefined;
  }
  const remaining = Math.ceil(
    (new Date(tenantData.trial_ends_at).getTime() - Date.now()) / 86400000,
  );
  return remaining > 0 ? remaining : undefined;
}

async function createEmbeddedSession(params: {
  priceId: string;
  tenantId: string;
  plan: SelfServicePlan;
  billingInterval: BillingInterval;
  customerId: string | null;
  customerEmail: string;
  trialDays?: number;
}) {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : 'https://attabl.com');

  // Render the embedded Stripe form in the user's language (FR-first market).
  // Without this, Stripe defaults to English on the otherwise-French checkout page.
  const cookieLocale = (await cookies()).get('NEXT_LOCALE')?.value;
  const stripeLocale: Stripe.Checkout.SessionCreateParams.Locale =
    cookieLocale === 'en-US' ? 'en' : 'fr';

  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    // `custom`: la page affiche son propre formulaire (Payment Element). Avec
    // `embedded`, Stripe imposait son en-tete (prix en double, description du
    // produit) qu'aucun style ne permet de retirer.
    ui_mode: 'custom',
    mode: 'subscription',
    locale: stripeLocale,
    payment_method_types: ['card'],
    line_items: [{ price: params.priceId, quantity: 1 }],
    metadata: {
      tenant_id: params.tenantId,
      plan: params.plan,
      billing_interval: params.billingInterval,
    },
    return_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    subscription_data: {
      ...(params.trialDays ? { trial_period_days: params.trialDays } : {}),
      metadata: {
        tenant_id: params.tenantId,
        plan: params.plan,
        billing_interval: params.billingInterval,
      },
    },
  };

  if (params.customerId) {
    sessionParams.customer = params.customerId;
  } else {
    sessionParams.customer_email = params.customerEmail;
  }

  return withStripeBreaker(() => stripe.checkout.sessions.create(sessionParams));
}

/**
 * Refus precoce: journalise (statut, code, restaurant si connu) et repond avec
 * un code stable que la page traduit. Jamais l'e-mail ni un secret ici. Avant,
 * aucun de ces refus n'etait journalise: un proprietaire bloque par la limite
 * de debit voyait "Le paiement ne s'est pas charge" et rien ne le montrait.
 */
function refuser(params: {
  status: number;
  code: string;
  error: string;
  tenantId?: string;
  headers?: Record<string, string>;
}): NextResponse {
  logger.warn('Embedded checkout: refus', {
    status: params.status,
    code: params.code,
    ...(params.tenantId ? { tenantId: params.tenantId } : {}),
  });
  return NextResponse.json(
    { error: params.error, code: params.code },
    { status: params.status, ...(params.headers ? { headers: params.headers } : {}) },
  );
}

/** Secondes avant le prochain essai, d'apres l'horodatage de fin de fenetre. */
function secondesAvantNouvelEssai(reset: number): number {
  const restant = Math.ceil((reset - Date.now()) / 1000);
  return restant > 0 ? restant : 60;
}

function isMissingStripeCustomer(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError &&
    error.code === 'resource_missing' &&
    error.param === 'customer'
  );
}

export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) {
      logger.warn('Embedded checkout: refus', { status: originErr.status, code: 'ORIGIN_REFUSED' });
      return originErr;
    }

    // Cle Stripe de test en production: aucune session, donc aucun abonnement gratuit.
    const carteFermee = refuseIfCardPaymentClosed();
    if (carteFermee) return carteFermee;

    const ip = getClientIp(request);
    const { success: allowed, reset } = await checkoutLimiter.check(ip);
    if (!allowed) {
      return refuser({
        status: 429,
        code: 'RATE_LIMITED',
        error: 'Trop de requêtes. Réessayez plus tard.',
        headers: { 'Retry-After': String(secondesAvantNouvelEssai(reset)) },
      });
    }

    // Le corps est lu AVANT la resolution: c'est lui qui nomme le restaurant a
    // abonner. Sans cette cible, un proprietaire de plusieurs etablissements se
    // faisait facturer le plus ancien (voir checkout-tenant.ts).
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return refuser({ status: 400, code: 'INVALID_BODY', error: 'Corps de requête invalide' });
    }

    const parseResult = checkoutBodySchema.safeParse(body);
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message ?? 'Donnees invalides';
      return refuser({ status: 400, code: 'INVALID_INPUT', error: firstError });
    }

    const { plan, billingInterval } = parseResult.data;

    const resolved = await resolveCheckoutTenant({ tenantSlug: parseResult.data.tenantSlug });
    if (!resolved.ok) {
      return refuser({ status: resolved.status, code: resolved.code, error: resolved.error });
    }

    // Deja paye par Orange Money pour la periode: pas de second abonnement.
    const refusOrangeMoney = await refuseIfPaidByOrangeMoney(resolved.tenant.tenant_id);
    if (refusOrangeMoney) return refusOrangeMoney;

    const tenantData = resolved.tenant.tenants;
    // Un abonnement MORT laissait son identifiant en base, et cette route
    // repondait 409 "utilisez le changement de plan" tandis que
    // update-subscription repondait 400 "creez un abonnement via le checkout":
    // un client resilie n'avait aucun chemin pour revenir payer. Voir
    // src/lib/billing/existing-subscription.ts.
    let verdictAbonnement;
    try {
      verdictAbonnement = await classifyExistingSubscription({
        subscriptionId: tenantData?.stripe_subscription_id,
        status: tenantData?.subscription_status,
        retrieveStripeStatus: retrieveStripeSubscriptionStatus,
      });
    } catch (err) {
      // Stripe injoignable: on ne sait pas si l'abonnement vit. On refuse,
      // jamais l'inverse - ouvrir la caisse ici facturerait peut-etre deux fois.
      logger.error('Checkout: statut d abonnement Stripe illisible', err, {
        tenantId: resolved.tenant.tenant_id,
      });
      return NextResponse.json(
        {
          error: "Vérification de l'abonnement impossible. Réessayez dans un instant.",
          code: 'SUBSCRIPTION_CHECK_FAILED',
        },
        { status: 503 },
      );
    }

    if (verdictAbonnement.kind === 'live') {
      return refuser({
        status: 409,
        code: 'EXISTING_SUBSCRIPTION',
        error: 'Ce tenant a déjà un abonnement actif. Utilisez le changement de plan.',
        tenantId: resolved.tenant.tenant_id,
      });
    }

    if (verdictAbonnement.kind === 'stale') {
      await clearStaleSubscriptionId(resolved.tenant.tenant_id, verdictAbonnement.subscriptionId);
    }

    const priceId = resolvePriceId(plan, billingInterval);
    const trialDays = tenantData ? buildTrialDays(tenantData) : undefined;
    const existingCustomerId = tenantData?.stripe_customer_id ?? null;

    // M-01: une session ouverte plus tot reste payable 24 h. On la ferme avant
    // d'en ouvrir une autre, sinon les deux peuvent etre payees.
    await expireOtherOpenCheckouts(stripe, {
      tenantId: resolved.tenant.tenant_id,
      customerId: existingCustomerId,
      email: resolved.email,
    });

    let session: Stripe.Checkout.Session;
    try {
      session = await createEmbeddedSession({
        priceId,
        tenantId: resolved.tenant.tenant_id,
        plan,
        billingInterval,
        customerId: existingCustomerId,
        customerEmail: resolved.email,
        trialDays,
      });
    } catch (stripeError) {
      if (existingCustomerId && isMissingStripeCustomer(stripeError)) {
        logger.warn('Embedded checkout: stale stripe_customer_id, retrying with email', {
          tenantId: resolved.tenant.tenant_id,
          customerId: existingCustomerId,
        });
        session = await createEmbeddedSession({
          priceId,
          tenantId: resolved.tenant.tenant_id,
          plan,
          billingInterval,
          customerId: null,
          customerEmail: resolved.email,
          trialDays,
        });
      } else {
        throw stripeError;
      }
    }

    if (!session.client_secret) {
      logger.error('Embedded checkout: session created without client_secret', undefined, {
        sessionId: session.id,
      });
      return NextResponse.json(
        { error: 'Session Stripe invalide (client_secret manquant)' },
        { status: 502 },
      );
    }

    return NextResponse.json({
      clientSecret: session.client_secret,
      timeZone: resolveTenantTimezone({ country: tenantData?.country }),
    });
  } catch (error: unknown) {
    logger.error('Stripe embedded checkout error', error);
    const { status, body } = toCheckoutApiError(error);
    return NextResponse.json(body, { status });
  }
}

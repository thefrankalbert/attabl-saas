import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { SubscriptionManager } from '@/components/tenant/SubscriptionManager';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { BILLING_READ } from '@/lib/admin-roles';
import { meetsRequirement } from '@/lib/permissions';
import { getTenantBillingIds } from '@/lib/billing/tenant-billing-ids';
import { getTranslations } from 'next-intl/server';
import { resolveDisplayedSubscriptionStatus } from '@/lib/billing/lapsed-trial';
import { trialExportOpenUntil } from '@/lib/billing/trial-end-window';
import { FREEZE_REASONS } from '@/lib/billing/freeze-reason';
import AdminSrTitle from '@/components/admin/AdminSrTitle';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { orangeMoneyNumberFor } from '@/lib/billing/orange-money/availability';
import { recentDeclarationCutoff } from '@/services/mobile-money-review.service';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';
import { isCardPaymentOpen } from '@/lib/stripe/card-payment';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navSubscription');
}

export const dynamic = 'force-dynamic';

export default async function SubscriptionPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const tTitle = await getTranslations('sidebar');
  const { tenantId, levels } = await requireAdminPermission(site, BILLING_READ);
  const tenantSlug = await resolvePageTenantSlug(site);

  // Récupérer le tenant et l'email du propriétaire (si possible)
  const tenant = await getTenant(tenantSlug);

  if (!tenant) {
    return <TenantNotFound />;
  }

  const supabase = await createClient();

  // Pour l'instant, on mock l'email s'il n'est pas dispo, le checkout demandera
  // En production, il faut récupérer l'email de l'utilisateur connecté via auth.users
  // Fetch billing fields not included in getTenant
  const [
    {
      data: { user },
    },
    { data: billingInfo },
    billingIds,
    { data: lastMobileMoney },
  ] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from('tenants')
      .select('subscription_current_period_end, billing_interval')
      .eq('id', tenant.id)
      .single(),
    // Stripe ids are not readable by `authenticated`: service role, filtered on
    // the tenant whose access requireAdminPermission just verified.
    getTenantBillingIds(tenantId),
    // Derniere declaration Orange Money de la semaine (lecture RLS: droit facturation).
    supabase
      .from('subscription_mm_payments')
      .select('status, amount, public_reason')
      .eq('tenant_id', tenant.id)
      .gt('created_at', recentDeclarationCutoff())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const orangeMoneyNumber = orangeMoneyNumberFor(tenant.currency);
  const mobileMoneyPayment =
    lastMobileMoney && lastMobileMoney.status !== 'applied'
      ? {
          status: lastMobileMoney.status as 'pending' | 'needs_review' | 'refused',
          amount: Number(lastMobileMoney.amount),
          reviewReason: lastMobileMoney.public_reason as string | null,
        }
      : null;
  // Un essai expire que le cron de 02:00 n'a pas encore gele se montre deja
  // gele, comme dans le reste de l'administration (meme regle que le layout).
  const displayedStatus = await resolveDisplayedSubscriptionStatus(tenant.id, {
    subscription_status: tenant.subscription_status,
    trial_ends_at: tenant.trial_ends_at,
  });
  const tenantWithEmail = {
    ...tenant,
    subscription_status: displayedStatus ?? undefined,
    email: user?.email,
    subscription_current_period_end: billingInfo?.subscription_current_period_end ?? null,
    billing_interval: billingInfo?.billing_interval ?? null,
    stripe_subscription_id: billingIds?.stripe_subscription_id ?? null,
  };

  const trialEnded =
    displayedStatus === 'frozen' &&
    (tenant.subscription_status === 'trial' ||
      tenant.freeze_reason === FREEZE_REASONS.TRIAL_EXPIRED);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <AdminSrTitle label={tTitle('navSubscription')} />
      <SubscriptionManager
        tenant={tenantWithEmail}
        siteSlug={tenantSlug}
        canPay={meetsRequirement(levels, 'billing.manage')}
        trialEnded={trialEnded}
        orangeMoneyNumber={orangeMoneyNumber}
        mobileMoneyPayment={mobileMoneyPayment}
        cardPaymentOpen={isCardPaymentOpen()}
        exportUntil={
          trialEnded && meetsRequirement(levels, 'reports.money')
            ? trialExportOpenUntil(tenant)
            : null
        }
      />
    </div>
  );
}

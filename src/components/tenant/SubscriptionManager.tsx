'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import type { SubscriptionPlan, BillingInterval } from '@/types/billing';
import { getTrialDaysRemaining, PLAN_NAMES } from '@/lib/plans/features';
import { CurrentPlanPanel } from './subscription/CurrentPlanPanel';
import { BillingIntervalToggle } from './subscription/BillingIntervalToggle';
import { PlanCard } from './subscription/PlanCard';
import { EnterpriseStrip } from './subscription/EnterpriseStrip';
import { FrozenAccessPanel } from './subscription/FrozenAccessPanel';
import { OrangeMoneyPayDialog } from './subscription/OrangeMoneyPayDialog';
import {
  MobileMoneyPaymentNotice,
  type MobileMoneyPaymentSummary,
} from './subscription/MobileMoneyPaymentNotice';
import {
  SELF_SERVICE_PLANS,
  BILLING_INTERVALS,
  type SelfServicePlan,
} from './subscription/pricing-format';
import { PLAN_FEATURES, INCLUDES_PLAN } from './subscription/plan-features';

interface Tenant {
  id: string;
  subscription_plan?: string;
  subscription_status?: string;
  trial_ends_at?: string | null;
  subscription_current_period_end: string | null;
  billing_interval: string | null;
  stripe_subscription_id?: string | null;
  email?: string;
}

const RECOMMENDED_PLAN: SelfServicePlan = 'pro';

/** Rang d'un plan: on ne recommande jamais un plan inferieur a l'actuel. */
function planRank(plan: string): number {
  const index = (SELF_SERVICE_PLANS as string[]).indexOf(plan);
  return index === -1 ? (plan === 'enterprise' ? SELF_SERVICE_PLANS.length : -1) : index;
}

export function SubscriptionManager({
  tenant,
  siteSlug,
  canPay,
  trialEnded = false,
  exportUntil = null,
  orangeMoneyNumber = null,
  mobileMoneyPayment = null,
  cardPaymentOpen = true,
}: {
  tenant: Tenant;
  siteSlug: string;
  /**
   * `billing.manage` ENTIER (le proprietaire). Le gerant ouvre la page avec le
   * niveau borne: il voit la formule, pas les gestes de paiement, que les
   * routes lui refuseraient (403).
   */
  canPay: boolean;
  /** Gel venu de la fin de l'essai (ecran de gel adapte). */
  trialEnded?: boolean;
  /** Fin de la fenetre d'export apres le gel d'un essai (ISO), sinon `null`. */
  exportUntil?: string | null;
  /**
   * Numero Orange Money d'ATTABL quand le paiement de l'abonnement par Orange
   * Money est ouvert pour ce restaurant (XOF/XAF), sinon `null` : on garde
   * alors la caisse Stripe.
   */
  orangeMoneyNumber?: string | null;
  /** Derniere declaration Orange Money a montrer (en cours ou refusee). */
  mobileMoneyPayment?: MobileMoneyPaymentSummary | null;
  /**
   * Faux quand Stripe tourne avec une cle de TEST en production (voir
   * `isCardPaymentOpen`): les routes de paiement refusent, donc sans Orange
   * Money les cartes d'offre n'ont pas de bouton et l'on annonce un contact.
   */
  cardPaymentOpen?: boolean;
}) {
  const t = useTranslations('admin');
  const router = useRouter();
  const [billingInterval, setBillingInterval] = useState<BillingInterval>(() =>
    BILLING_INTERVALS.includes(tenant.billing_interval as BillingInterval)
      ? (tenant.billing_interval as BillingInterval)
      : 'monthly',
  );
  const [isLoading, setIsLoading] = useState<SelfServicePlan | null>(null);
  const [isBillingLoading, setIsBillingLoading] = useState(false);
  const [orangeMoneyPlan, setOrangeMoneyPlan] = useState<SelfServicePlan | null>(null);
  const hasSubscription = Boolean(tenant.stripe_subscription_id);

  const currentPlan = (tenant.subscription_plan || 'starter') as SubscriptionPlan;
  const currentStatus = tenant.subscription_status || 'trial';

  const handleChangePlan = async (plan: SelfServicePlan) => {
    setIsLoading(plan);
    // Existing subscriber: change plan in place (proration). Otherwise start a checkout.
    if (hasSubscription) {
      try {
        const res = await fetch('/api/update-subscription', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan, billingInterval }),
        });
        const data = (await res.json()) as { error?: string };
        if (res.ok) {
          toast.success(t('subscription.planChanged'));
          router.refresh();
        } else {
          toast.error(data.error || t('subscription.planChangeError'));
        }
      } catch (error) {
        logger.error('Failed to change plan', error);
        toast.error(t('subscription.planChangeError'));
      } finally {
        setIsLoading(null);
      }
    } else if (orangeMoneyNumber) {
      setIsLoading(null);
      setOrangeMoneyPlan(plan);
    } else {
      // `tenant` nomme le restaurant a abonner: sans lui, un proprietaire de
      // plusieurs etablissements se faisait facturer le plus ancien.
      router.push(
        `/checkout?plan=${plan}&interval=${billingInterval}&tenant=${encodeURIComponent(siteSlug)}`,
      );
    }
  };

  const handleManageBilling = async () => {
    setIsBillingLoading(true);
    try {
      const res = await fetch('/api/billing-portal', { method: 'POST' });
      const data = (await res.json()) as { url?: string };
      if (data.url) {
        window.location.href = data.url;
      } else {
        toast.error(t('subscription.planChangeError'));
        setIsBillingLoading(false);
      }
    } catch (error) {
      logger.error('Failed to open billing portal', error);
      toast.error(t('subscription.planChangeError'));
      setIsBillingLoading(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="shrink-0">
        <CurrentPlanPanel
          plan={currentPlan}
          status={currentStatus}
          periodEnd={
            currentStatus === 'trial'
              ? (tenant.trial_ends_at ?? null)
              : tenant.subscription_current_period_end
          }
          trialDaysLeft={
            currentStatus === 'trial' && tenant.trial_ends_at
              ? getTrialDaysRemaining(tenant.trial_ends_at)
              : null
          }
          billingInterval={billingInterval}
          hasSubscription={hasSubscription}
          // Portail Stripe ferme avec la carte (cle de test en production).
          canOpenPortal={canPay && cardPaymentOpen}
          isBillingLoading={isBillingLoading}
          onManageBilling={handleManageBilling}
        />
      </div>

      {currentStatus === 'frozen' && (
        <FrozenAccessPanel
          trialEnded={trialEnded}
          exportUntil={canPay ? exportUntil : null}
          orangeMoney={orangeMoneyNumber !== null}
        />
      )}

      {mobileMoneyPayment && <MobileMoneyPaymentNotice payment={mobileMoneyPayment} />}

      {canPay ? (
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto scrollbar-hide">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="shrink-0 text-sm font-semibold text-app-text">
              {t('subscription.changePlan')}
            </h2>
            <BillingIntervalToggle value={billingInterval} onChange={setBillingInterval} />
          </div>
          <p className="mb-4 text-xs text-app-text-muted">
            {t(orangeMoneyNumber ? 'subscription.orangeMoney.hint' : 'subscription.cardHint')}
          </p>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {SELF_SERVICE_PLANS.map((plan) => (
              <PlanCard
                key={plan}
                plan={plan}
                features={PLAN_FEATURES[plan]}
                includesPlan={INCLUDES_PLAN[plan]}
                billingInterval={billingInterval}
                isCurrent={currentPlan === plan}
                isRecommended={plan === RECOMMENDED_PLAN && planRank(plan) > planRank(currentPlan)}
                isLoading={isLoading === plan}
                disabled={isLoading !== null || isBillingLoading}
                onChoose={() => handleChangePlan(plan)}
                ctaLabel={
                  !hasSubscription && currentPlan === plan
                    ? t('subscription.subscribeTo', { plan: PLAN_NAMES[plan] })
                    : undefined
                }
                // Sans abonnement (essai, gele, resilie), la formule actuelle se paie aussi.
                repayable={!hasSubscription}
                // Un abonne Stripe change d'offre par carte (update-subscription),
                // meme quand Orange Money est ouvert: sans carte, pas de bouton.
                showAction={cardPaymentOpen || (orangeMoneyNumber !== null && !hasSubscription)}
              />
            ))}
          </div>

          <div className="mt-3 pb-4">
            <EnterpriseStrip supportHref={`/sites/${siteSlug}/admin/support`} />
          </div>
          {orangeMoneyNumber && (
            <OrangeMoneyPayDialog
              plan={orangeMoneyPlan}
              billingInterval={billingInterval}
              number={orangeMoneyNumber}
              onClose={() => setOrangeMoneyPlan(null)}
            />
          )}
        </div>
      ) : (
        <p className="mt-5 text-sm text-app-text-secondary">{t('subscription.ownerPaysOnly')}</p>
      )}
    </div>
  );
}

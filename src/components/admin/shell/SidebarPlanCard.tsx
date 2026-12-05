'use client';

import Link from 'next/link';
import { CircleArrowUp01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { getTrialDaysRemaining } from '@/lib/plans/features';

interface SidebarPlanCardProps {
  basePath: string;
  /** Current plan display name (e.g. "Starter"), already localized/capitalized. */
  planName: string;
  /** Current plan in upper case (STARTER / PRO / BUSINESS / ENTERPRISE / TRIAL). */
  planRaw: string;
  /** Fin d'essai (ISO): donne le compte a rebours quand le plan est "trial". */
  trialEndsAt?: string | null;
}

/**
 * Upsell target from the current plan. Only plans below Pro are invited to
 * upgrade: a Pro, Business or Enterprise tenant already pays for the full
 * product, and pushing the next tier at every screen reads as nagging (decision
 * du proprietaire, 2026-11-17). Case-insensitive; starter and unknown plans
 * upsell to Pro. An active trial has everything (offre Business): nothing to
 * unlock, the card invites to choose a plan instead. Pure + exported for unit
 * testing.
 */
export function getUpsellTarget(planRaw: string): 'pro' | 'choose' | null {
  const current = planRaw.toLowerCase();
  if (current === 'trial') return 'choose';
  if (current === 'pro' || current === 'business' || current === 'enterprise') return null;
  return 'pro';
}

/**
 * Upgrade card in the sidebar footer, shown to plans below Pro (Card, Badge and
 * Button from shadcn). Hidden in icon mode (no room) and on short viewports, as
 * in the validated preview. Admin palette (neutral + blue accent), never the
 * brand lime.
 */
export function SidebarPlanCard({
  basePath,
  planName,
  planRaw,
  trialEndsAt,
}: SidebarPlanCardProps) {
  const t = useTranslations('sidebar');
  // Horloge nulle cote serveur et pendant l'hydratation: le serveur ne lit jamais
  // `Date.now()` ici, donc aucune difference de texte entre serveur et navigateur.
  const nowMs = useMinuteClock();

  const target = getUpsellTarget(planRaw);
  if (!target) return null;

  const isTrial = target === 'choose';
  const daysLeft = nowMs === null ? 0 : getTrialDaysRemaining(trialEndsAt, nowMs);

  return (
    <Card className="gap-0 group-data-[collapsible=icon]:hidden [@media(max-height:820px)]:hidden">
      <CardContent className="grid gap-1 p-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          {isTrial ? t('planCardTitle') : t('planLabel', { plan: planName })}
          {isTrial && <Badge variant="info">{planName}</Badge>}
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          {isTrial
            ? daysLeft > 0
              ? t('planCardTrialDays', { count: daysLeft })
              : t('planCardTrial')
            : t('planCardUpsellPro')}
        </p>
        <Button asChild size="sm">
          <Link href={`${basePath}/subscription`} prefetch={false}>
            <HugeiconsIcon icon={CircleArrowUp01Icon} size={16} strokeWidth={1.5} />
            {isTrial ? t('planCardTrialCta') : t('planCardUpgradeCta')}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

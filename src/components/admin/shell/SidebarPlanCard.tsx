'use client';

import Link from 'next/link';
import { CircleArrowUp01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface SidebarPlanCardProps {
  basePath: string;
  /** Current plan display name (e.g. "Starter"), already localized/capitalized. */
  planName: string;
  /** Current plan in upper case (STARTER / PRO / BUSINESS / ENTERPRISE / TRIAL). */
  planRaw: string;
}

/**
 * Upsell target from the current plan. Only plans below Pro are invited to
 * upgrade: a Pro, Business or Enterprise tenant already pays for the full
 * product, and pushing the next tier at every screen reads as nagging (decision
 * du proprietaire, 2026-11-17). An active trial has everything and is announced
 * by TrialNotice in the header. Case-insensitive; starter and unknown plans
 * upsell to Pro. Pure + exported for unit testing.
 */
export function getUpsellTarget(planRaw: string): 'pro' | null {
  const current = planRaw.toLowerCase();
  if (['trial', 'pro', 'business', 'enterprise'].includes(current)) return null;
  return 'pro';
}

/**
 * Upgrade card in the sidebar footer, shown to plans below Pro (Card and Button
 * from shadcn). Hidden in icon mode (no room) and on short viewports, as in the
 * validated preview. Admin palette (neutral + blue accent), never the brand lime.
 */
export function SidebarPlanCard({ basePath, planName, planRaw }: SidebarPlanCardProps) {
  const t = useTranslations('sidebar');
  if (!getUpsellTarget(planRaw)) return null;

  return (
    <Card className="gap-0 group-data-[collapsible=icon]:hidden [@media(max-height:820px)]:hidden">
      <CardContent className="grid gap-1 p-4">
        <div className="text-sm font-medium">{t('planLabel', { plan: planName })}</div>
        <p className="mb-2 text-xs text-muted-foreground">{t('planCardUpsellPro')}</p>
        <Button asChild size="sm">
          <Link href={`${basePath}/subscription`} prefetch={false}>
            <HugeiconsIcon icon={CircleArrowUp01Icon} size={16} strokeWidth={1.5} />
            {t('planCardUpgradeCta')}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

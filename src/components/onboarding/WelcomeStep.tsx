'use client';

import {
  ArrowRight01Icon,
  MenuRestaurantIcon,
  Restaurant01Icon,
  Rocket01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { IconTile } from '@/components/admin/dashboard/IconTile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

import { Ico } from './onboarding-ui';

interface WelcomeStepProps {
  tenantName: string;
  tenantSlug?: string;
  needsSubscription?: boolean;
  onStart: () => void;
}

const PHASES = [
  { icon: Store01Icon, label: 'phaseIdentity', desc: 'phaseIdentityDesc' },
  { icon: MenuRestaurantIcon, label: 'phaseTablesMenu', desc: 'phaseMenuDesc' },
  { icon: Rocket01Icon, label: 'phaseLaunch', desc: 'phaseLaunchDesc' },
] as const;

export function WelcomeStep({
  tenantName,
  tenantSlug,
  needsSubscription,
  onStart,
}: WelcomeStepProps) {
  const t = useTranslations('onboarding');

  return (
    // The page root is overflow-hidden: this column is the one that scrolls on a short screen.
    <main className="flex h-full min-h-0 items-start justify-center overflow-y-auto px-5 py-6 [@media(min-height:820px)]:py-12">
      <Card className="w-full max-w-md animate-in fade-in slide-in-from-bottom-2 duration-500">
        <CardContent className="grid gap-6 p-6 sm:p-8">
          {/* Brand pill. Neutral accent: owner decision 2026-11-28 (rule 09). */}
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Ico icon={Restaurant01Icon} />
            </span>
            <span className="text-base font-semibold tracking-tight">ATTABL</span>
          </div>

          <div className="grid gap-1">
            <h1 className="break-words text-2xl font-semibold tracking-tight text-balance">
              {t('welcomeTitle', { name: tenantName || '' })}
            </h1>
            <p className="text-sm text-app-text-secondary">{t('studioSubtitle')}</p>
          </div>

          <ol className="grid gap-3">
            {PHASES.map((phase) => (
              <li key={phase.label} className="flex items-center gap-3">
                <IconTile icon={phase.icon} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t(phase.label)}</p>
                  <p className="text-xs text-app-text-secondary">{t(phase.desc)}</p>
                </div>
              </li>
            ))}
          </ol>

          <Button onClick={onStart} className="min-h-11 w-full">
            {t('welcomeCTA')}
            <Ico icon={ArrowRight01Icon} />
          </Button>

          {needsSubscription && tenantSlug ? (
            <div className="grid gap-2 text-center">
              <p className="text-sm font-semibold">{t('subscriptionNeededTitle')}</p>
              <p className="text-xs text-app-text-secondary">{t('subscriptionNeededDesc')}</p>
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/sites/${tenantSlug}/admin/subscription`}>
                  {t('subscriptionNeededCta')}
                </Link>
              </Button>
            </div>
          ) : (
            /* Trial reminder */
            <Badge variant="secondary" className="justify-self-center">
              {t('trialReminder')}
            </Badge>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

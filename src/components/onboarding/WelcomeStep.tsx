'use client';

import {
  ArrowRight01Icon,
  MenuRestaurantIcon,
  Restaurant01Icon,
  Rocket01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { IconTile } from '@/components/admin/dashboard/IconTile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';

import { Ico } from './onboarding-ui';

interface WelcomeStepProps {
  tenantName: string;
  tenantSlug?: string;
  needsSubscription?: boolean;
  /** Nombre d'ecrans du parcours, le meme que le compteur "Etape n sur N" */
  stepCount: number;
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
  stepCount,
  onStart,
}: WelcomeStepProps) {
  const t = useTranslations('onboarding');

  return (
    // The page root is overflow-hidden: this column is the one that scrolls on a short screen.
    // The card centres with m-auto, which (unlike items-center) never clips its top.
    <main className="flex h-full min-h-0 flex-col overflow-y-auto p-4 md:py-8">
      <Card className="m-auto grid w-full max-w-md shrink-0 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500 lg:max-w-4xl lg:grid-cols-2">
        {/* Real photo from the home page: banner on phones, left column from 1024px. */}
        <div className="relative h-40 [clip-path:ellipse(130%_100%_at_50%_0%)] sm:h-56 lg:h-auto lg:min-h-[34rem] lg:[clip-path:none]">
          <Image
            src="/marketing/home/serveuse.webp"
            alt=""
            fill
            priority
            sizes="448px"
            className="object-cover object-[center_15%]"
          />
        </div>

        <CardContent className="grid content-center gap-5 p-5 text-center sm:gap-6 sm:p-8 lg:p-10">
          {/* Brand line. Neutral accent: owner decision 2026-11-28 (rule 09). */}
          <div className="flex items-center justify-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Ico icon={Restaurant01Icon} />
            </span>
            <span className="text-sm font-semibold tracking-tight">{t('welcomeGreeting')}</span>
          </div>

          <div className="grid gap-2">
            <h1 className="break-words text-3xl font-semibold tracking-tight text-balance lg:text-4xl">
              {t('welcomeTitle', { name: tenantName || '' })}
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Badge variant="outline">{t('welcomeSteps', { count: stepCount })}</Badge>
              <Badge variant="outline">{t('welcomeDuration')}</Badge>
            </div>
            <p className="text-base text-balance text-app-text-secondary">{t('studioSubtitle')}</p>
          </div>

          <ItemGroup className="gap-2 text-left">
            {PHASES.map((phase) => (
              <Item key={phase.label} role="listitem" variant="outline" size="sm">
                <ItemMedia>
                  <IconTile icon={phase.icon} size="sm" />
                </ItemMedia>
                <ItemContent className="min-w-0">
                  <ItemTitle>{t(phase.label)}</ItemTitle>
                  <ItemDescription className="line-clamp-none text-xs">
                    {t(phase.desc)}
                  </ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>

          <Button onClick={onStart} className="min-h-12 w-full text-base">
            {t('welcomeCTA')}
            <Ico icon={ArrowRight01Icon} />
          </Button>

          {needsSubscription && tenantSlug ? (
            <div className="grid gap-2 text-center">
              <p className="text-sm font-semibold text-balance">{t('subscriptionNeededTitle')}</p>
              <p className="text-xs text-pretty text-app-text-secondary">
                {t('subscriptionNeededDesc')}
              </p>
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

'use client';

import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Loading03Icon,
  Rocket01Icon,
} from '@hugeicons/core-free-icons';

import { Button } from '@/components/ui/button';

import { Ico } from './onboarding-ui';
import type { ScreenKey } from './onboarding-steps';

interface OnboardingBottomNavProps {
  canGoBack: boolean;
  isLastScreen: boolean;
  saving: boolean;
  screenKey: ScreenKey | null;
  tenantName: string;
  t: (key: string) => string;
  goPrev: () => void;
  goNext: () => void;
  completeOnboarding: () => void;
}

export function OnboardingBottomNav({
  canGoBack,
  isLastScreen,
  saving,
  screenKey,
  tenantName,
  t,
  goPrev,
  goNext,
  completeOnboarding,
}: OnboardingBottomNavProps) {
  return (
    <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-app-border bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-8 lg:rounded-b-xl">
      {/* Back button */}
      {canGoBack ? (
        <Button
          type="button"
          variant="ghost"
          onClick={goPrev}
          aria-label={t('back')}
          className="min-h-11"
        >
          <Ico icon={ArrowLeft01Icon} />
          <span className="hidden sm:inline">{t('back')}</span>
        </Button>
      ) : (
        <span />
      )}

      {/* Continue / Launch button */}
      {isLastScreen ? (
        <Button onClick={completeOnboarding} disabled={saving} className="min-h-11">
          {saving ? (
            <Ico icon={Loading03Icon} className="animate-spin" />
          ) : (
            <>
              {t('launchCTA')}
              <Ico icon={Rocket01Icon} />
            </>
          )}
        </Button>
      ) : (
        <Button
          onClick={goNext}
          disabled={saving || (screenKey === 'establishment' && !tenantName.trim())}
          className="min-h-11"
        >
          {saving ? (
            <Ico icon={Loading03Icon} className="animate-spin" />
          ) : (
            <>
              {t('next')}
              <Ico icon={ArrowRight01Icon} />
            </>
          )}
        </Button>
      )}
    </footer>
  );
}

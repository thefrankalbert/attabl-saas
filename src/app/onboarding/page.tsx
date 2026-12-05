'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';

import './onboarding-brand.css';

import { BrandingStep } from '@/components/onboarding/BrandingStep';
import { EstablishmentStep } from '@/components/onboarding/EstablishmentStep';
import { LaunchStep } from '@/components/onboarding/LaunchStep';
import { MenuStep } from '@/components/onboarding/MenuStep';
import { OnboardingBottomNav } from '@/components/onboarding/OnboardingBottomNav';
import { OnboardingLoadingSkeleton } from '@/components/onboarding/OnboardingLoadingSkeleton';
import { OnboardingTopNav } from '@/components/onboarding/OnboardingTopNav';
import { OnboardingPreviewPane } from '@/components/onboarding/OnboardingPreviewPane';
import { OnboardingStepsRail } from '@/components/onboarding/OnboardingStepsRail';
import { flattenScreens } from '@/components/onboarding/onboarding-screens';
import { StepErrorBoundary } from '@/components/onboarding/StepErrorBoundary';
import { TablesStep } from '@/components/onboarding/TablesStep';
import { useOnboarding } from '@/components/onboarding/use-onboarding';
import { WelcomeStep } from '@/components/onboarding/WelcomeStep';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type { OnboardingData } from '@/components/onboarding/types';

// --- Component -----------------------------------------------------------------

export default function OnboardingPage() {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');
  // Same neutral tokens as the dashboard (.admin-shell); the `dark` class must sit on the same element.
  const { resolvedTheme } = useTheme();
  const shellClass = cn('admin-shell onboarding-brand', resolvedTheme === 'dark' && 'dark');

  const {
    phase,
    subScreen,
    loading,
    loadError,
    needsSubscription,
    saving,
    error,
    setError,
    direction,
    autoSaveStatus,
    data,
    updateData,
    phases,
    screenKey,
    isLastScreen,
    canGoBack,
    touchStartXRef,
    phaseIsComplete,
    goNext,
    goPrev,
    goToPhase,
    completeOnboarding,
    startStudio,
  } = useOnboarding();

  // --- Content rendering ----------------------------------------------------

  const renderScreen = () => {
    if (!screenKey) return null;
    switch (screenKey) {
      case 'establishment':
        return <EstablishmentStep data={data} updateData={updateData} />;
      case 'branding':
        return <BrandingStep data={data} updateData={updateData} />;
      case 'details':
        return <EstablishmentStep data={data} updateData={updateData} variant="details" />;
      case 'tables':
        return <TablesStep data={data} updateData={updateData} />;
      case 'menu':
        return <MenuStep data={data} updateData={updateData} />;
      case 'qr':
        return <LaunchStep data={data} updateData={updateData} variant="qr" />;
      case 'summary':
        return <LaunchStep data={data} updateData={updateData} variant="summary" />;
    }
  };

  // --- Loading skeleton -----------------------------------------------------

  if (loading) {
    return <OnboardingLoadingSkeleton />;
  }

  // --- Saved state unreadable: block, never show an empty studio -------------

  if (loadError) {
    return (
      /* Standalone page - h-dvh is intentional */
      <div
        className={cn(
          shellClass,
          'h-dvh overflow-x-clip overflow-y-auto flex items-start justify-center bg-sidebar px-5 py-6 [@media(min-height:820px)]:py-12 text-app-text',
        )}
      >
        <div className="w-full max-w-sm space-y-4 text-center">
          <Alert variant="destructive">
            <AlertDescription>
              <p className="font-semibold">{t('loadErrorTitle')}</p>
              <p className="mt-1 text-sm">{loadError}</p>
            </AlertDescription>
          </Alert>
          <Button className="min-h-[44px] w-full" onClick={() => window.location.reload()}>
            {tc('retry')}
          </Button>
        </div>
      </div>
    );
  }

  // --- Welcome screen (phase 0) ---------------------------------------------

  if (phase === 0) {
    return (
      /* Standalone page - h-dvh is intentional */
      <div
        className={cn(shellClass, 'h-dvh overflow-hidden flex flex-col bg-sidebar text-app-text')}
      >
        <WelcomeStep
          tenantName={data.tenantName}
          tenantSlug={data.tenantSlug}
          needsSubscription={needsSubscription}
          onStart={startStudio}
        />
      </div>
    );
  }

  // --- Studio layout (phases 1-3) -------------------------------------------

  const screens = flattenScreens(phases);
  const currentIndex = screens.findIndex((s) => s.phase === phase && s.sub === subScreen);

  return (
    /* Standalone page - h-dvh is intentional */
    <div
      className={cn(shellClass, 'h-dvh overflow-x-clip overflow-y-hidden bg-sidebar text-app-text')}
    >
      <div className="grid h-full lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[240px_minmax(0,1fr)_400px]">
        <OnboardingStepsRail
          screens={screens}
          currentIndex={currentIndex}
          phase={phase}
          phaseIsComplete={phaseIsComplete}
          goToPhase={goToPhase}
          autoSaved={autoSaveStatus === 'saved'}
          t={t}
        />

        {/* Form column */}
        <div className="flex min-h-0 min-w-0 flex-col bg-background lg:my-2 lg:rounded-xl lg:shadow-sm">
          <OnboardingTopNav
            phases={phases}
            phase={phase}
            screens={screens}
            currentIndex={currentIndex}
            tenantName={data.tenantName}
            autoSaveStatus={autoSaveStatus}
            t={t}
            phaseIsComplete={phaseIsComplete}
            goToPhase={goToPhase}
          />

          <main
            className="flex-1 min-h-0 overflow-y-auto scroll-smooth px-4 py-8 md:px-8 md:py-12"
            data-onboarding-scroll
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches[0].clientX;
            }}
            onTouchEnd={(e) => {
              const diff = touchStartXRef.current - e.changedTouches[0].clientX;
              if (Math.abs(diff) > 80) {
                if (diff > 0 && !isLastScreen) goNext();
                if (diff < 0 && canGoBack) goPrev();
              }
            }}
          >
            {/* Animated content */}
            <div
              key={`${phase}-${subScreen}`}
              className={cn(
                'mx-auto w-full max-w-xl',
                direction === 'forward'
                  ? 'animate-in slide-in-from-right-4 fade-in duration-200'
                  : 'animate-in slide-in-from-left-4 fade-in duration-200',
              )}
            >
              <StepErrorBoundary
                key={`eb-${phase}-${subScreen}`}
                fallback={
                  <div className="p-8 text-center">
                    <p className="text-status-error">{t('stepError')}</p>
                  </div>
                }
              >
                {renderScreen()}
              </StepErrorBoundary>

              {error && (
                <div className="pb-2 pt-6">
                  <Alert variant="destructive">
                    <AlertDescription className="flex items-center justify-between">
                      <span>{error}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tc('aria.close')}
                        onClick={() => setError(null)}
                        className="text-destructive/60 hover:text-destructive ml-3 shrink-0 h-8 w-8"
                      >
                        <span className="sr-only">{tc('close')}</span>
                        &times;
                      </Button>
                    </AlertDescription>
                  </Alert>
                </div>
              )}
            </div>
          </main>

          <OnboardingBottomNav
            canGoBack={canGoBack}
            isLastScreen={isLastScreen}
            saving={saving}
            screenKey={screenKey}
            tenantName={data.tenantName}
            t={t}
            goPrev={goPrev}
            goNext={goNext}
            completeOnboarding={completeOnboarding}
          />
        </div>

        <OnboardingPreviewPane data={data} t={t} />
      </div>
    </div>
  );
}

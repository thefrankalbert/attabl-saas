'use client';

import { useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';

import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

// --- Loading skeleton -----------------------------------------------------
// Same grid as the studio (rail from xl, preview from lg) to avoid a layout jump.

const subscribeNothing = () => () => {};

export function OnboardingLoadingSkeleton() {
  const { resolvedTheme } = useTheme();
  // The server does not know the theme (next-themes reads it from the browser):
  // reading it in the first client render broke hydration in dark mode. Until
  // mounted, stay invisible on the body background, which already follows the
  // theme, rather than paint the light tokens.
  const mounted = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  return (
    /* Standalone page - h-dvh is intentional */
    <div
      className={cn(
        'h-dvh overflow-x-clip overflow-y-hidden',
        mounted ? 'admin-shell onboarding-brand bg-sidebar text-app-text' : 'invisible',
        mounted && resolvedTheme === 'dark' && 'dark',
      )}
    >
      <div className="grid h-full lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[240px_minmax(0,1fr)_400px]">
        <div className="hidden flex-col gap-3 p-6 xl:flex">
          <Skeleton className="h-7 w-28" />
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col bg-background lg:my-2 lg:rounded-xl lg:shadow-sm">
          <div className="flex h-16 shrink-0 items-center gap-4 border-b border-app-border px-4 md:px-8">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
          <div className="flex-1 min-h-0 space-y-6 px-4 py-8 md:px-8 md:py-12">
            <div className="mx-auto w-full max-w-xl space-y-6">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </div>
        </div>

        <div className="hidden items-center justify-center p-6 lg:flex">
          <Skeleton className="aspect-[433/882] w-[min(320px,calc((100dvh-7rem)*433/882))] rounded-[2.5rem]" />
        </div>
      </div>
    </div>
  );
}

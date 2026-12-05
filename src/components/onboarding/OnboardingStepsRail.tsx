'use client';

import { Restaurant01Icon } from '@hugeicons/core-free-icons';
import Link from 'next/link';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { Ico } from './onboarding-ui';
import { DONE_ICON, SCREEN_ICONS, type FlatScreen } from './onboarding-screens';

interface OnboardingStepsRailProps {
  screens: FlatScreen[];
  currentIndex: number;
  phase: number;
  phaseIsComplete: (p: number) => boolean;
  goToPhase: (targetPhase: number) => void;
  autoSaved: boolean;
  t: (key: string) => string;
}

/** Vertical steps list, shown from xl. A finished step takes you back to the start of its phase. */
export function OnboardingStepsRail({
  screens,
  currentIndex,
  phase,
  phaseIsComplete,
  goToPhase,
  autoSaved,
  t,
}: OnboardingStepsRailProps) {
  return (
    <aside className="hidden h-full min-h-0 flex-col gap-6 overflow-hidden p-6 xl:flex">
      <Link href="/" aria-label={t('home')} className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Ico icon={Restaurant01Icon} />
        </span>
        <span className="text-base font-semibold tracking-tight">ATTABL</span>
      </Link>
      <nav aria-label={t('progressLabel')} className="grid gap-1">
        {screens.map((s, i) => {
          const done = i < currentIndex;
          const current = i === currentIndex;
          const canJump = done && s.phase < phase && phaseIsComplete(s.phase);
          return (
            <Button
              key={s.key}
              type="button"
              variant="ghost"
              onClick={() => {
                if (canJump) goToPhase(s.phase);
              }}
              disabled={!canJump}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'h-auto justify-start gap-3 rounded-lg p-2 text-left font-normal transition-colors disabled:opacity-100',
                current ? 'bg-app-card shadow-xs ring-1 ring-app-border' : 'hover:bg-app-hover',
              )}
            >
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-md border',
                  done
                    ? 'border-transparent bg-status-success-bg text-status-success'
                    : current
                      ? 'border-app-border bg-app-card text-app-text'
                      : 'border-app-border text-app-text-secondary',
                )}
              >
                <Ico icon={done ? DONE_ICON : SCREEN_ICONS[s.key]} />
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    'block text-sm',
                    current ? 'font-medium' : 'text-app-text-secondary',
                  )}
                >
                  {t(`rail.${s.key}.label`)}
                </span>
                <span className="block truncate text-xs text-app-text-secondary">
                  {t(`rail.${s.key}.hint`)}
                </span>
              </span>
            </Button>
          );
        })}
      </nav>
      <p className="mt-auto flex items-center gap-2 px-2 text-xs text-app-text-secondary">
        {autoSaved ? t('autoSaved') : null}
      </p>
    </aside>
  );
}

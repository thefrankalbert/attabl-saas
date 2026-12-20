'use client';

import { useState } from 'react';
import {
  CheckmarkCircle02Icon,
  CloudOffIcon,
  Home01Icon,
  Loading03Icon,
  Logout03Icon,
  MenuRestaurantIcon,
  Rocket01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress, ProgressValue } from '@/components/shared/progress';

import { Ico } from './onboarding-ui';
import type { FlatScreen } from './onboarding-screens';
import type { PhaseDefinition } from './onboarding-steps';

const PHASE_ICONS: Record<string, IconSvgElement> = {
  phaseIdentity: Store01Icon,
  phaseTablesMenu: MenuRestaurantIcon,
  phaseMenu: MenuRestaurantIcon,
  phaseLaunch: Rocket01Icon,
};

interface OnboardingTopNavProps {
  phases: PhaseDefinition[];
  phase: number;
  screens: FlatScreen[];
  currentIndex: number;
  tenantName: string;
  autoSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  t: (key: string, values?: Record<string, string | number>) => string;
  phaseIsComplete: (p: number) => boolean;
  goToPhase: (targetPhase: number) => void;
}

export function OnboardingTopNav({
  phases,
  phase,
  screens,
  currentIndex,
  tenantName,
  autoSaveStatus,
  t,
  phaseIsComplete,
  goToPhase,
}: OnboardingTopNavProps) {
  const tc = useTranslations('common');
  const [loggingOut, setLoggingOut] = useState(false);
  const total = screens.length;
  const current = screens[currentIndex] ?? screens[0];
  // Aucun ecran correspondant (ex: type d'etablissement change): afficher la premiere etape.
  const shownIndex = Math.max(currentIndex, 0);

  // Se deconnecter ou changer de compte sans finir le parcours: le brouillon
  // est deja enregistre cote serveur, la reprise se fera a la prochaine
  // connexion. Rechargement complet voulu pour vider l'etat du navigateur.
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    await fetch('/api/auth/signout', { method: 'POST' }).catch(() => undefined);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu a la deconnexion, comme ShellAccountMenu (2026-11-24)
    window.location.assign('/login');
  };

  const progress = total > 0 ? Math.round((shownIndex / Math.max(total - 1, 1)) * 100) : 0;

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-app-border px-4 md:px-8">
        {/* Home link (the steps rail carries the logo from xl) */}
        <Link
          href="/"
          className="hidden size-9 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-app-hover sm:flex xl:hidden"
          title={t('home')}
          aria-label={t('home')}
        >
          <Ico icon={Home01Icon} className="text-app-text-secondary" />
        </Link>

        {/* Current step */}
        <div className="min-w-0 flex-1">
          <p className="flex text-xs text-app-text-secondary">
            {/* Sous 640 px, la place va a l'etape : le nom du restaurant revient a partir de sm. */}
            <span className="hidden min-w-0 truncate font-semibold text-app-text sm:inline">
              {tenantName || 'ATTABL'}
            </span>
            <span className="hidden shrink-0 whitespace-pre sm:inline"> - </span>
            <span className="shrink-0">{t('stepOf', { current: shownIndex + 1, total })}</span>
          </p>
          <p className="truncate text-sm font-medium">
            {current ? t(`rail.${current.key}.label`) : ''}
          </p>
        </div>

        {/* Phase buttons (compact, sm to xl: the rail replaces them above; under sm the
          bottom bar "Precedent" covers going back and the step line keeps its room) */}
        <div className="hidden gap-1 sm:flex xl:hidden">
          {phases.map((phaseDef, idx) => {
            const phaseNum = idx + 1;
            const isActive = phase === phaseNum;
            const isCompleted = phase > phaseNum;
            const isFuture = phase < phaseNum;
            const icon = PHASE_ICONS[phaseDef.labelKey] ?? Store01Icon;

            return (
              <Button
                key={phaseNum}
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  if (isCompleted && phaseIsComplete(phaseNum)) goToPhase(phaseNum);
                }}
                className={cn(
                  'min-h-11 min-w-11 rounded-lg',
                  isActive
                    ? 'bg-app-card text-app-text ring-1 ring-app-border'
                    : isCompleted
                      ? 'text-app-text-secondary hover:bg-app-hover'
                      : 'text-app-text-muted opacity-40',
                )}
                disabled={isFuture}
                aria-label={t(phaseDef.labelKey)}
                aria-current={isActive ? 'step' : undefined}
              >
                <Ico icon={isCompleted ? CheckmarkCircle02Icon : icon} />
              </Button>
            );
          })}
        </div>

        {/* Right: auto-save status + theme toggle + logout */}
        <div className="flex shrink-0 items-center gap-2">
          {autoSaveStatus === 'saving' && (
            <span className="flex items-center gap-1 text-xs text-app-text-secondary">
              <Ico icon={Loading03Icon} size={12} className="animate-spin" />
              <span className="sr-only xl:not-sr-only">{t('autoSaving')}</span>
            </span>
          )}
          {autoSaveStatus === 'saved' && (
            <span className="flex items-center gap-1 text-xs text-app-text-secondary">
              <Ico icon={CheckmarkCircle02Icon} size={12} />
              <span className="sr-only xl:not-sr-only">{t('autoSaved')}</span>
            </span>
          )}
          {autoSaveStatus === 'error' && (
            <Badge variant="destructive" className="gap-1 whitespace-nowrap" role="status">
              <Ico icon={CloudOffIcon} size={12} />
              <span className="sr-only sm:not-sr-only">{t('autoSaveFailed')}</span>
            </Badge>
          )}
          <ThemeToggle variant="segmented" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label={tc('logout')}
            title={tc('logout')}
            className="min-h-11 min-w-11 text-app-text-muted hover:text-app-text"
          >
            {loggingOut ? (
              <Ico icon={Loading03Icon} className="animate-spin" />
            ) : (
              <Ico icon={Logout03Icon} />
            )}
          </Button>
        </div>
      </header>
      {/* Progression: une barre et son pourcentage sur une ligne. */}
      <Progress
        value={progress}
        aria-label={t('progressLabel')}
        className="shrink-0 flex-nowrap items-center px-4 py-3 md:px-8"
      >
        <ProgressValue className="order-last text-xs" />
      </Progress>
    </>
  );
}

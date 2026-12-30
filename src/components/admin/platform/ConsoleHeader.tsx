'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowLeft, MessageSquare, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UpdateAvailableBanner } from '@/components/admin/UpdateAvailableBanner';

// Sous 360 px, quatre onglets ne tiennent sur une ligne qu'en petit texte.
const TAB_TRIGGER = 'h-11 flex-1 px-2 max-[359px]:px-1 max-[359px]:text-xs md:px-4';
const HEADER_LINK = 'h-11 min-w-11 text-app-text';

/** Titre, liens, theme et onglets de la console. */
export function ConsoleHeader({
  appVersion,
  toReview,
  isDark,
  onToggleTheme,
}: {
  appVersion?: string;
  /** Paiements a regarder, ecrit sur l'onglet. */
  toReview: number;
  isDark: boolean;
  onToggleTheme: () => void;
}) {
  const t = useTranslations('admin.platform');
  return (
    <header className="border-b border-app-border px-4 py-3 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-base font-semibold sm:text-lg">{t('title')}</h1>
          <p className="hidden text-sm text-app-text-secondary sm:block">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {appVersion && <UpdateAvailableBanner currentVersion={appVersion} collapsed />}
          <Button asChild variant="outline" className={HEADER_LINK}>
            <Link href="/admin/platform/retours-beta" aria-label={t('betaFeedbackLink')}>
              <MessageSquare className="size-4" />
              <span className="hidden lg:inline">{t('betaFeedbackLink')}</span>
            </Link>
          </Button>
          <Button asChild variant="outline" className={HEADER_LINK}>
            <Link href="/admin/tenants" aria-label={t('back')}>
              <ArrowLeft className="size-4" />
              <span className="hidden lg:inline">{t('back')}</span>
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            onClick={onToggleTheme}
            aria-label={t('toggleTheme')}
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
        <TabsList className="h-13 w-full md:w-auto">
          <TabsTrigger value="due" className={TAB_TRIGGER}>
            {t('dueDates.tab')}
          </TabsTrigger>
          <TabsTrigger value="active" className={TAB_TRIGGER}>
            {t('tabActive')}
          </TabsTrigger>
          <TabsTrigger value="payments" className={TAB_TRIGGER}>
            {t('mobileMoney.tab')}
            {toReview > 0 ? ` (${toReview})` : ''}
          </TabsTrigger>
          <TabsTrigger value="settings" className={TAB_TRIGGER}>
            {t('settings.tab')}
          </TabsTrigger>
        </TabsList>
      </div>
    </header>
  );
}

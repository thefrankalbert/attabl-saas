'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight01Icon, CheckmarkCircle02Icon, Copy01Icon } from '@hugeicons/core-free-icons';

import { Button } from '@/components/ui/button';

import { Ico } from '../onboarding-ui';

interface LaunchMenuUrlProps {
  menuUrl: string;
  accentColor: string;
}

export function LaunchMenuUrl({ menuUrl, accentColor }: LaunchMenuUrlProps) {
  const t = useTranslations('onboarding');
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup du minuteur si l'ecran est quitte avant la fin des 2 s.
  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(menuUrl);
      setCopied(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API not available
    }
  };

  return (
    <div className="mb-6 rounded-lg border border-app-border p-4">
      <p className="mb-2 text-sm font-medium text-app-text">{t('menuLinkLabel')}</p>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 break-all rounded-md border border-app-border bg-app-elevated/40 px-3 py-2.5 font-mono text-xs text-app-text">
          {menuUrl}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('copyUrl')}
          onClick={handleCopyUrl}
          className="min-h-11 min-w-11 shrink-0"
          title={t('copyUrl')}
        >
          {copied ? (
            <Ico icon={CheckmarkCircle02Icon} className="text-status-success" />
          ) : (
            <Ico icon={Copy01Icon} />
          )}
        </Button>
        <Button variant="outline" size="icon" asChild className="min-h-11 min-w-11 shrink-0">
          <a
            href={menuUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('openMenuUrl')}
            title={t('openMenuUrl')}
          >
            <Ico icon={ArrowUpRight01Icon} />
          </a>
        </Button>
      </div>
      {copied && (
        <p className="mt-2 text-xs font-medium" style={{ color: accentColor }}>
          {t('urlCopied')}
        </p>
      )}
    </div>
  );
}

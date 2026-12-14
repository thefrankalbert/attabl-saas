'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { getMainAppPath } from '@/lib/app-url';

const DISMISS_KEY = 'attabl_onboarding_dismissed';

/**
 * `tenantSlug` makes "Reprendre" resume THIS establishment. Without it the
 * onboarding opened the most recent unfinished one, which for an owner with
 * two unfinished establishments was the other restaurant.
 */
export function OnboardingResumeDialog({ tenantSlug }: { tenantSlug: string }) {
  const t = useTranslations('admin');
  const router = useRouter();
  const [open, setOpen] = useState(() => {
    if (typeof window === 'undefined') return true;
    return sessionStorage.getItem(DISMISS_KEY) !== 'true';
  });

  const handleResume = () => {
    const path = `/onboarding?site=${encodeURIComponent(tenantSlug)}`;
    const onboardingUrl = getMainAppPath(path);
    if (typeof window !== 'undefined' && window.location.origin !== new URL(onboardingUrl).origin) {
      window.location.assign(onboardingUrl);
      return;
    }
    router.push(path);
  };

  const handleSkip = () => {
    sessionStorage.setItem(DISMISS_KEY, 'true');
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleSkip()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('onboardingResumeTitle')}</DialogTitle>
          <DialogDescription>{t('onboardingResumeDesc')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="ghost" onClick={handleSkip}>
            {t('onboardingResumeSkip')}
          </Button>
          <Button onClick={handleResume}>{t('onboardingResumeCta')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

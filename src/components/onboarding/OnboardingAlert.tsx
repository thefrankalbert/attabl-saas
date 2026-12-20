'use client';

import { Alert01Icon, AlertCircleIcon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import { Ico } from './onboarding-ui';

/** Message of the current step, pinned above the bottom bar so it is never below the fold. */
export function OnboardingAlert({
  message,
  warning,
  onClose,
}: {
  message: string;
  /** A warning the user may ignore (empty menu), not a blocking error. */
  warning: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');

  return (
    <div className="shrink-0 px-4 pb-3 md:px-8">
      <Alert
        variant={warning ? 'default' : 'destructive'}
        className="mx-auto max-w-xl pr-14 shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-200"
      >
        <Ico icon={warning ? Alert01Icon : AlertCircleIcon} />
        <AlertTitle>{t(warning ? 'alertWarningTitle' : 'alertErrorTitle')}</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={tc('aria.close')}
          onClick={onClose}
          className="absolute right-1.5 top-1.5 size-11"
        >
          <Ico icon={Cancel01Icon} />
        </Button>
      </Alert>
    </div>
  );
}

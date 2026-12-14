'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  InformationCircleIcon,
  Notification01Icon,
  NotificationOff01Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { usePushSubscription } from '@/hooks/usePushSubscription';
import { actionSendTestAlert } from '@/app/actions/push-test';

interface PushOptInProps {
  tenantId: string;
}

export function PushOptIn({ tenantId }: PushOptInProps) {
  const t = useTranslations('pushNotifications');
  const { isSubscribed, isSupported, isLoading, motifIndisponible, subscribe, unsubscribe } =
    usePushSubscription({
      tenantId,
    });
  const [isTesting, startTest] = useTransition();
  const sendTest = () =>
    startTest(async () => {
      const res = await actionSendTestAlert();
      if (res.success) toast.success(t('testSent'));
      else toast.error(t(`testErrors.${res.error}`));
    });

  // DISPARAITRE SANS UN MOT N'EST PAS ACCEPTABLE. Le composant rendait `null`
  // des que le push etait indisponible: un restaurateur sur iPhone qui n'a pas
  // installe l'application sur son ecran d'accueil ne voyait aucun bouton et
  // aucune explication. Chaque cas a maintenant son message.
  if (!isSupported) {
    if (!motifIndisponible) return null;
    return (
      <div className="flex items-start gap-3 rounded-lg border border-app-border p-4">
        <HugeiconsIcon
          icon={InformationCircleIcon}
          size={20}
          strokeWidth={1.5}
          className="mt-0.5 shrink-0 text-app-text-muted"
        />
        <div>
          <p className="text-sm font-medium">{t('title')}</p>
          <p className="text-xs text-app-text-secondary">{t(`unavailable.${motifIndisponible}`)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-app-border p-4">
      <div className="flex items-center gap-3">
        {isSubscribed ? (
          <HugeiconsIcon
            icon={Notification01Icon}
            size={20}
            strokeWidth={1.5}
            className="text-[var(--success)]"
          />
        ) : (
          <HugeiconsIcon
            icon={NotificationOff01Icon}
            size={20}
            strokeWidth={1.5}
            className="text-app-text-muted"
          />
        )}
        <div>
          <p className="text-sm font-medium">{t('title')}</p>
          <p className="text-xs text-app-text-secondary">
            {isSubscribed ? t('enabledDesc') : t('disabledDesc')}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
        {isSubscribed && (
          <Button variant="outline" size="sm" onClick={sendTest} disabled={isTesting}>
            {isTesting ? t('loading') : t('test')}
          </Button>
        )}
        <Button
          variant={isSubscribed ? 'outline' : 'default'}
          size="sm"
          onClick={() => (isSubscribed ? unsubscribe() : subscribe())}
          disabled={isLoading}
        >
          {isLoading ? t('loading') : isSubscribed ? t('disable') : t('enable')}
        </Button>
      </div>
    </div>
  );
}

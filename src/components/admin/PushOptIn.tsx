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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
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
      <Item variant="outline">
        <ItemMedia>
          <HugeiconsIcon icon={InformationCircleIcon} size={20} strokeWidth={1.5} />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{t('title')}</ItemTitle>
          <ItemDescription className="line-clamp-none">
            {t(`unavailable.${motifIndisponible}`)}
          </ItemDescription>
        </ItemContent>
      </Item>
    );
  }

  return (
    <Item variant="outline">
      <ItemMedia>
        <HugeiconsIcon
          icon={isSubscribed ? Notification01Icon : NotificationOff01Icon}
          size={20}
          strokeWidth={1.5}
          className={isSubscribed ? 'text-[var(--success)]' : 'text-app-text-muted'}
        />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{t('title')}</ItemTitle>
        <ItemDescription className="line-clamp-none">
          {isSubscribed ? t('enabledDesc') : t('disabledDesc')}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {isSubscribed && (
          <Button type="button" variant="outline" size="sm" onClick={sendTest} disabled={isTesting}>
            {isTesting ? t('loading') : t('test')}
          </Button>
        )}
        <Button
          type="button"
          variant={isSubscribed ? 'outline' : 'default'}
          size="sm"
          onClick={() => (isSubscribed ? unsubscribe() : subscribe())}
          disabled={isLoading}
        >
          {isLoading ? t('loading') : isSubscribed ? t('disable') : t('enable')}
        </Button>
      </ItemActions>
    </Item>
  );
}

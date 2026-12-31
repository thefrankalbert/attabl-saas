'use client';

import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  CloudOffIcon,
  MailValidation01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DISCRET } from '../espace/morceaux';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';

export function NothingToDo({ unknown }: { unknown: number }) {
  const t = useTranslations('admin.platform.dueDates');
  return (
    <Empty className="border border-solid border-foreground/[0.09] bg-app-card dark:bg-transparent">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} className="text-status-success" />
        </EmptyMedia>
        <EmptyTitle>{t('nothing.title')}</EmptyTitle>
        <EmptyDescription>
          {t('nothing.detail')}
          {unknown > 0 && ` ${t('nothing.unknown', { count: unknown })}`}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** Une lecture ratee ne doit jamais ressembler a une liste vide. */
export function ReadFailed({ onRetry, pending }: { onRetry: () => void; pending: boolean }) {
  const t = useTranslations('admin.platform.dueDates');
  return (
    <Empty
      className="border border-solid border-foreground/[0.09] bg-app-card dark:bg-transparent"
      role="alert"
    >
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HugeiconsIcon icon={CloudOffIcon} className="text-status-error" />
        </EmptyMedia>
        <EmptyTitle>{t('failed.title')}</EmptyTitle>
        <EmptyDescription>{t('failed.detail')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="ghost"
          className={cn(DISCRET, 'h-11 lg:h-9')}
          onClick={onRetry}
          disabled={pending}
        >
          {t('failed.retry')}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** L'adresse se regle sur le serveur : l'ecran le dit, sans bouton. */
export function MorningEmail({ ready }: { ready: boolean }) {
  const t = useTranslations('admin.platform.dueDates');
  if (ready) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-app-text-secondary max-md:text-sm">
        <HugeiconsIcon
          icon={MailValidation01Icon}
          className="size-4 shrink-0 text-status-success"
          aria-hidden
        />
        {t('email.ready')}
      </p>
    );
  }
  return (
    <Alert className="border-status-warning/40 bg-status-warning-bg">
      <HugeiconsIcon icon={Alert02Icon} className="size-4" />
      <AlertTitle className="leading-snug">{t('email.missingTitle')}</AlertTitle>
      <AlertDescription>{t('email.missing')}</AlertDescription>
    </Alert>
  );
}

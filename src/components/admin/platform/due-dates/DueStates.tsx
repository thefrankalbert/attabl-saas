'use client';

import { CheckCircle2, CloudOff, MailCheck, MailWarning } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
    <Empty className="border border-app-border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CheckCircle2 className="text-status-success" />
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
export function ReadFailed({
  onRetry,
  pending,
  what = 'failed',
}: {
  onRetry: () => void;
  pending: boolean;
  what?: 'failed' | 'tenantsFailed';
}) {
  const t = useTranslations('admin.platform.dueDates');
  return (
    <Empty className="border border-app-border" role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CloudOff className="text-status-error" />
        </EmptyMedia>
        <EmptyTitle>{t(`${what}.title`)}</EmptyTitle>
        <EmptyDescription>{t(`${what}.detail`)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button className="h-11" onClick={onRetry} disabled={pending}>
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
      <p className="flex items-center gap-2 text-sm text-app-text-secondary">
        <MailCheck className="size-4 shrink-0 text-status-success" aria-hidden />
        {t('email.ready')}
      </p>
    );
  }
  return (
    <Alert className="border-status-warning/40 bg-status-warning-bg">
      <MailWarning className="size-4" />
      <AlertTitle className="leading-snug">{t('email.missingTitle')}</AlertTitle>
      <AlertDescription>{t('email.missing')}</AlertDescription>
    </Alert>
  );
}

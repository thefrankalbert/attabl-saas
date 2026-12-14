import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { CancelCircleIcon, Clock01Icon } from '@hugeicons/core-free-icons';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export interface MobileMoneyPaymentSummary {
  status: 'pending' | 'needs_review' | 'refused';
  amount: number;
  reviewReason: string | null;
}

/** Etat de la derniere declaration Orange Money du restaurant. */
export function MobileMoneyPaymentNotice({ payment }: { payment: MobileMoneyPaymentSummary }) {
  const t = useTranslations('admin.subscription.orangeMoney');
  const refused = payment.status === 'refused';
  return (
    <Alert className="mt-4 shrink-0">
      {refused ? (
        <HugeiconsIcon icon={CancelCircleIcon} className="size-4 text-status-error" />
      ) : (
        <HugeiconsIcon icon={Clock01Icon} className="size-4 text-status-warning" />
      )}
      <AlertTitle>{t(refused ? 'refusedTitle' : 'pendingTitle')}</AlertTitle>
      <AlertDescription>
        {refused
          ? t('refusedBody', { reason: payment.reviewReason ?? '' })
          : t(payment.status === 'needs_review' ? 'reviewBody' : 'pendingBody')}
      </AlertDescription>
    </Alert>
  );
}

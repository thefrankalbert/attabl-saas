'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import {
  actionDecideMobileMoneyPayment,
  actionSetMobileMoneyBalance,
} from '@/app/actions/mobile-money-admin';
import type { MobileMoneyReview } from '@/services/mobile-money-review.service';
import { MobileMoneyReviewPanel } from './MobileMoneyReviewPanel';

/** Onglet "Paiements" de la console : decisions avec code TOTP recent. */
export function MobileMoneyTab({
  review,
  renderedAt,
}: {
  /** Null quand la lecture a echoue cote serveur. */
  review: MobileMoneyReview | null;
  /** Heure du rendu serveur (ISO), pour juger le silence du telephone. */
  renderedAt: string;
}) {
  const t = useTranslations('admin.platform');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { reverifiable, dialog } = useReverification();
  const run = (
    action: () => Promise<{ success?: boolean; error?: string; code?: string }>,
    done: () => void,
  ) =>
    startTransition(async () => {
      const res = await reverifiable(action);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(t('done'));
        done();
        router.refresh();
      }
    });

  if (!review) {
    return (
      <p className="py-10 text-center text-sm text-app-text-muted">
        {t('mobileMoney.unavailable')}
      </p>
    );
  }
  return (
    <>
      <MobileMoneyReviewPanel
        review={review}
        now={renderedAt}
        pending={isPending}
        onDecide={(decision, done) => run(() => actionDecideMobileMoneyPayment(decision), done)}
        onSetBalance={(deviceId, balanceCents, done) =>
          run(() => actionSetMobileMoneyBalance({ deviceId, balanceCents }), done)
        }
      />
      {dialog}
    </>
  );
}

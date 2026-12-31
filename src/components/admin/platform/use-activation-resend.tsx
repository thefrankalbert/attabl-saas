'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { actionResendActivation } from '@/app/actions/platform-admin';
import type { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { ActivationLinkPanel, type ActivationLinkOutcome } from './ActivationLinkPanel';
import { cn } from '@/lib/utils';
import { ACCENT, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';

/** "Renvoyer le lien" d'activation, et la fenetre qui dit ce qui est parti. */
export function useActivationResend(
  reverifiable: ReturnType<typeof useReverification>['reverifiable'],
  startTransition: (fn: () => Promise<void>) => void,
) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.createClient');
  const router = useRouter();
  const [outcome, setOutcome] = useState<ActivationLinkOutcome | null>(null);

  function resendActivation(tn: PlatformTenantRow) {
    startTransition(async () => {
      const res = await reverifiable(() => actionResendActivation(tn.id));
      if (res.error || !res.success) {
        toast.error(res.error ?? t('genericError'));
        return;
      }
      setOutcome({
        restaurantName: tn.name,
        emailDelivered: res.emailDelivered ?? false,
        activationUrl: res.activationUrl ?? null,
        recovery: res.mode === 'recovery',
      });
      router.refresh();
    });
  }

  const linkDialog = (
    <Dialog open={outcome !== null} onOpenChange={(o) => !o && setOutcome(null)}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{t('resendTitle')}</DialogTitle>
          <DialogDescription>{outcome?.restaurantName}</DialogDescription>
        </DialogHeader>
        {outcome && <ActivationLinkPanel outcome={outcome} />}
        <DialogFooter>
          <Button className={cn(ACCENT, 'min-h-[44px]')} onClick={() => setOutcome(null)}>
            {t('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { resendActivation, linkDialog };
}

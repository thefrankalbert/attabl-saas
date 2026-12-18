'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { Copy01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PLAN_NAMES } from '@/lib/plans/features';
import type { BillingInterval } from '@/types/billing';
import { planBilledTotal, type SelfServicePlan } from './pricing-format';

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`;

/**
 * Paiement de l'abonnement par Orange Money : le restaurant paie au numero
 * d'ATTABL, puis tape le numero de transaction de son SMS. La verification
 * est automatique (SMS lu par le telephone ATTABL).
 */
export function OrangeMoneyPayDialog({
  plan,
  billingInterval,
  number,
  onClose,
}: {
  plan: SelfServicePlan | null;
  billingInterval: BillingInterval;
  /** Numero Orange Money d'ATTABL, affiche tel quel. */
  number: string;
  onClose: () => void;
}) {
  const t = useTranslations('admin.subscription.orangeMoney');
  const router = useRouter();
  const [ref, setRef] = useState('');
  const [payer, setPayer] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = plan ? planBilledTotal(plan, billingInterval) : 0;

  const submit = async () => {
    if (!plan) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/billing/orange-money/declare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, billingInterval, transactionRef: ref, payerPhone: payer }),
      });
      const body = (await res.json()) as { data?: { status: string }; error?: string };
      if (!res.ok || !body.data) {
        setError(body.error ?? t('error'));
        return;
      }
      toast.success(body.data.status === 'applied' ? t('confirmed') : t('pending'));
      setRef('');
      setPayer('');
      onClose();
      router.refresh();
    } catch {
      setError(t('error'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={plan !== null} onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="text-center sm:text-center">
          <DialogTitle>{t('title', { plan: plan ? PLAN_NAMES[plan] : '' })}</DialogTitle>
          <DialogDescription>
            {t(billingInterval === 'yearly' ? 'durationYear' : 'durationMonth')}
          </DialogDescription>
        </DialogHeader>

        <p className="text-center text-3xl font-bold tabular-nums">{fcfa(amount)}</p>

        <div className="rounded-xl border border-app-border p-4 text-center">
          <p className="text-sm text-app-text-secondary">{t('sendTo')}</p>
          <div className="mt-1 flex items-center justify-center gap-1">
            <span className="text-xl font-semibold tabular-nums">{number}</span>
            <Button
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11"
              aria-label={t('copy')}
              onClick={() => {
                void navigator.clipboard?.writeText(number.replace(/\s/g, ''));
                toast.success(t('copied'));
              }}
            >
              <HugeiconsIcon icon={Copy01Icon} className="size-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="om-payer">{t('payerLabel')}</Label>
          <Input
            id="om-payer"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="70 11 22 33"
            value={payer}
            onChange={(e) => setPayer(e.target.value)}
          />
          <p className="text-xs text-app-text-muted">{t('payerHint')}</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="om-transaction">{t('refLabel')}</Label>
          <Input
            id="om-transaction"
            autoComplete="off"
            placeholder="CI261201.0930.11223344"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            aria-invalid={error !== null}
          />
          <p className="text-xs text-app-text-muted">{t('refHint')}</p>
          {error && <p className="text-sm text-status-error">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            className="min-h-11 w-full"
            disabled={sending || ref.trim().length < 6 || payer.replace(/\D/g, '').length < 8}
            onClick={submit}
          >
            {sending ? t('sending') : t('submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

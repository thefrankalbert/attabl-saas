'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Switch } from '@/components/ui/switch';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { actionUpdatePaymentMethods } from '@/app/actions/payment-methods';
import { ACTIVE_PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payments/methods';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, Wallet01Icon } from '@hugeicons/core-free-icons';

interface PaymentMethodsSettingsProps {
  initialMethods: string[];
}

const ACTIVE_IDS = ACTIVE_PAYMENT_METHOD_IDS as string[];

export function PaymentMethodsSettings({ initialMethods }: PaymentMethodsSettingsProps) {
  const t = useTranslations('admin.settings');
  // Drop any stored-but-now-inactive method (e.g. a legacy "card"). Otherwise it
  // stays in the Set, is never shown as a toggle, and gets re-sent on save - which
  // the Server Action rejects ("moyen de paiement non supporte"). Falls back to the
  // active defaults if sanitizing leaves nothing.
  const [enabled, setEnabled] = useState<Set<string>>(() => {
    const sanitized = initialMethods.filter((m) => ACTIVE_IDS.includes(m));
    return new Set(sanitized.length > 0 ? sanitized : ACTIVE_IDS);
  });
  const [isPending, startTransition] = useTransition();

  const toggle = (method: PaymentMethodId) => {
    // At least one way to pay must stay on: say so instead of ignoring the click.
    if (enabled.has(method) && enabled.size <= 1) {
      toast.error(t('paymentMethodsAtLeastOne'));
      return;
    }
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(method)) {
        if (next.size <= 1) return prev;
        next.delete(method);
      } else {
        next.add(method);
      }
      return next;
    });
  };

  const handleSave = () => {
    startTransition(async () => {
      const result = await actionUpdatePaymentMethods(Array.from(enabled));
      if (result.success) {
        toast.success(t('paymentMethodsSaved'));
      } else {
        toast.error(result.error || t('paymentMethodsError'));
      }
    });
  };

  return (
    <SettingsGroup
      icon={Wallet01Icon}
      title={t('paymentMethodsTitle')}
      description={t('paymentMethodsDesc')}
      action={
        // type="button": ce bloc est dans le <form> des reglages; un bouton par defaut (submit) enverrait tout le formulaire.
        <Button type="button" onClick={handleSave} disabled={isPending} size="sm">
          {isPending ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              strokeWidth={1.5}
              size={16}
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            t('savePaymentMethods')
          )}
        </Button>
      }
    >
      {ACTIVE_PAYMENT_METHOD_IDS.map((method) => (
        <SettingRow
          inline
          key={method}
          label={t(`paymentMethod.${method}.label`)}
          description={t(`paymentMethod.${method}.desc`)}
          htmlFor={`pm-${method}`}
        >
          <Switch
            id={`pm-${method}`}
            checked={enabled.has(method)}
            onCheckedChange={() => toggle(method)}
            aria-label={t(`paymentMethod.${method}.label`)}
          />
        </SettingRow>
      ))}
    </SettingsGroup>
  );
}

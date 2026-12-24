'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Switch } from '@/components/ui/switch';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { actionUpdatePaymentMethods } from '@/app/actions/payment-methods';
import {
  ACTIVE_PAYMENT_METHOD_IDS,
  paymentMethodsForCountry,
  type PaymentMethodId,
} from '@/lib/payments/methods';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, Wallet01Icon } from '@hugeicons/core-free-icons';

interface PaymentMethodsSettingsProps {
  initialMethods: string[];
  /** `tenants.country`: only the methods used in this country are listed. */
  country?: string | null;
}

const ACTIVE_IDS = ACTIVE_PAYMENT_METHOD_IDS as string[];

export function PaymentMethodsSettings({ initialMethods, country }: PaymentMethodsSettingsProps) {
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

  // Methods of other countries stay stored as they are (not listed, not
  // offered at the till): changing the country brings them back.
  const listed = paymentMethodsForCountry(country);
  const listedEnabled = listed.filter((m) => enabled.has(m)).length;

  const toggle = (method: PaymentMethodId) => {
    // At least one way to pay must stay on: say so instead of ignoring the click.
    if (enabled.has(method) && listedEnabled <= 1) {
      toast.error(t('paymentMethodsAtLeastOne'));
      return;
    }
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(method)) {
        next.delete(method);
      } else {
        next.add(method);
      }
      return next;
    });
  };

  const handleSave = () => {
    // Only hidden methods left on (country changed since): the till would have none.
    if (listedEnabled === 0) {
      toast.error(t('paymentMethodsAtLeastOne'));
      return;
    }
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
      {listed.map((method) => (
        <SettingRow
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

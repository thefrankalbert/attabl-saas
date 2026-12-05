'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isValidPaymentReference, normalizePaymentReference } from '@/lib/payments/methods';

interface PaymentReferenceInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Smaller field for the narrow order panel. */
  compact?: boolean;
}

/**
 * Numero de reference de la transaction (ordre du proprietaire 2026-12-05).
 * Le paiement mobile money ou carte se fait sur le telephone ou le terminal ;
 * la caisse recopie ici la reference qu'il a generee. Affiche pour tout moyen
 * sauf les especes. L'erreur de format n'apparait qu'une fois la saisie
 * commencee : un champ vide garde l'aide, et le bouton d'encaissement reste
 * desactive.
 */
export function PaymentReferenceInput({
  value,
  onChange,
  disabled,
  compact = false,
}: PaymentReferenceInputProps) {
  const t = useTranslations('payment');
  const id = useId();
  const typed = normalizePaymentReference(value) !== '';
  const invalid = typed && !isValidPaymentReference(value);

  return (
    <div className="flex w-full shrink-0 flex-col gap-1.5">
      <Label htmlFor={id} className={compact ? 'text-xs' : undefined}>
        {t('referenceLabel')}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        required
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={64}
        placeholder={t('referencePlaceholder')}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-help`}
        className={compact ? 'h-9 text-base md:text-sm' : 'h-11 text-base'}
      />
      <p
        id={`${id}-help`}
        className={invalid ? 'text-xs text-status-error' : 'text-xs text-app-text-secondary'}
      >
        {invalid ? t('referenceInvalid') : t('referenceHelp')}
      </p>
    </div>
  );
}

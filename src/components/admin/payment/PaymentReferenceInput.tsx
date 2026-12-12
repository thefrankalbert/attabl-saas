'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  isValidPaymentReference,
  normalizePaymentReference,
  paymentReferenceLooksOff,
} from '@/lib/payments/methods';

/** Formes d'exemple (inventees) par moyen, pour l'avertissement de format. */
const EXAMPLES: Record<string, string> = {
  orange_money: 'MP261205.1730.12345678',
  moov_money: 'DCA123BCDE',
  wave: 'T_ABCD1234EFGH5678',
};

interface PaymentReferenceInputProps {
  /** Moyen choisi : sert a l'avertissement de format (jamais bloquant). */
  method?: string | null;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Smaller field for the narrow order panel. */
  compact?: boolean;
}

/**
 * Numero de reference de la transaction (ordre du proprietaire 2026-12-05).
 * Le paiement mobile money se fait sur le telephone ; la caisse recopie ici
 * la reference qu'il a generee. Affiche pour le mobile money seulement (ni
 * especes ni carte, decision du proprietaire du 2026-12-12). L'avertissement de format ne bloque rien. L'erreur de format n'apparait qu'une fois la saisie
 * commencee : un champ vide garde l'aide, et le bouton d'encaissement reste
 * desactive.
 */
export function PaymentReferenceInput({
  method,
  value,
  onChange,
  disabled,
  compact = false,
}: PaymentReferenceInputProps) {
  const t = useTranslations('payment');
  const id = useId();
  const typed = normalizePaymentReference(value) !== '';
  const invalid = typed && !isValidPaymentReference(value);
  const off = !invalid && !!method && paymentReferenceLooksOff(method, value);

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
        className={
          invalid
            ? 'text-xs text-status-error'
            : off
              ? 'text-xs text-status-warning'
              : 'text-xs text-app-text-secondary'
        }
      >
        {invalid
          ? t('referenceInvalid')
          : off
            ? t('referenceOff', { example: EXAMPLES[method as string] })
            : t('referenceHelp')}
      </p>
    </div>
  );
}

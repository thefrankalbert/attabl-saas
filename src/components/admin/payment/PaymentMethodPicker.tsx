'use client';

import { useTranslations } from 'next-intl';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useEnabledPaymentMethods } from '@/contexts/PaymentMethodsContext';
import { useContext } from 'react';
import { PermissionsContext } from '@/contexts/PermissionsContext';
import {
  ACTIVE_PAYMENT_METHOD_IDS,
  DEFAULT_PAYMENT_METHODS,
  isMerchantMethod,
  type PaymentMethodId,
} from '@/lib/payments/methods';

/**
 * Moyens proposes au caissier: actifs dans le registre ET actives pour le
 * restaurant (`enabled_payment_methods`, defaut especes + carte). Les especes
 * restent le repli si l'intersection est vide.
 *
 * Lot 3 (F.4) : un poste qui n'a "Encaisser" qu'au niveau borne (le serveur)
 * ne voit que le mobile money declare. La base refuse le reste de toute facon.
 * Hors du fournisseur de droits (ecran sans membre), aucun filtre n'est pose :
 * l'action serveur et la base restent juges.
 */
export function usePaymentMethodChoices(): PaymentMethodId[] {
  const enabled = useEnabledPaymentMethods() ?? DEFAULT_PAYMENT_METHODS;
  const permissions = useContext(PermissionsContext);
  const choices = ACTIVE_PAYMENT_METHOD_IDS.filter((id) => enabled.includes(id));
  if (permissions?.levels['orders.pay'] === 'limited') return choices.filter(isMerchantMethod);
  return choices.length > 0 ? choices : ['cash'];
}

/**
 * Garde le moyen choisi tant qu'il est propose, sinon retombe sur le defaut.
 * Ordre 2026-12-05 : aucun moyen autre que les especes n'est pre-selectionne
 * en silence. Sans especes proposees, le caissier choisit lui-meme le
 * portefeuille (null = rien de choisi, l'encaissement reste bloque).
 */
export function effectivePaymentMethod(
  chosen: PaymentMethodId | null,
  choices: readonly PaymentMethodId[],
): PaymentMethodId | null {
  if (chosen && choices.includes(chosen)) return chosen;
  return choices.includes('cash') ? 'cash' : null;
}

interface PaymentMethodPickerProps {
  value: PaymentMethodId | null;
  onChange: (method: PaymentMethodId) => void;
  choices: readonly PaymentMethodId[];
  disabled?: boolean;
}

/**
 * Selecteur du moyen de paiement. Masque seulement quand les especes sont le
 * seul moyen propose : un portefeuille unique reste visible, le caissier le
 * choisit (jamais de mobile money pre-selectionne en silence).
 */
export function PaymentMethodPicker({
  value,
  onChange,
  choices,
  disabled,
}: PaymentMethodPickerProps) {
  const t = useTranslations('payment');
  const tm = useTranslations('admin.settings.paymentMethod');
  if (choices.length === 0 || (choices.length === 1 && choices[0] === 'cash')) return null;

  const label = (id: PaymentMethodId) =>
    id === 'card' ? t('cardTerminal') : id === 'cash' ? t('cash') : tm(`${id}.label`);

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={value ?? ''}
      onValueChange={(next) => {
        // Radix renvoie '' quand on reclique le choix actif: on garde le choix.
        const picked = choices.find((id) => id === next);
        if (picked) onChange(picked);
      }}
      disabled={disabled}
      aria-label={t('paymentMethod')}
      className="grid w-full shrink-0 auto-rows-fr grid-cols-2 gap-2 data-[variant=outline]:shadow-none"
    >
      {choices.map((id) => (
        // Choix actif aux couleurs des pastilles de l'admin (ReportsSummaryHeader,
        // StockHistoryFilters): `bg-accent` y est presque noir et le texte par
        // defaut le rendait illisible (constate au navigateur le 2026-11-14).
        // whitespace-normal: dans le panneau de la fiche commande (224 px),
        // "Carte (terminal)" sortait du bouton; il passe sur deux lignes.
        <ToggleGroupItem
          key={id}
          value={id}
          className="h-auto min-h-[44px] whitespace-normal rounded-md py-1.5 first:rounded-md last:rounded-md data-[variant=outline]:border-l text-center text-sm leading-tight font-bold data-[state=on]:border-app-text data-[state=on]:bg-app-text data-[state=on]:text-app-bg"
        >
          {label(id)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

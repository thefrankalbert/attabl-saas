'use client';

import { useTranslations } from 'next-intl';
import { ALL_PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payments/methods';

const isKnown = (method: string): method is PaymentMethodId =>
  (ALL_PAYMENT_METHOD_IDS as string[]).includes(method);

/** Nom affiche d'un moyen de paiement ; un moyen inconnu garde son code. */
export function usePaymentMethodLabel() {
  const t = useTranslations('admin.settings.paymentMethod');
  return (method: string) => (isKnown(method) ? t(`${method}.label`) : method);
}

'use client';

import { useOrderReadyAlert } from '@/hooks/useOrderReadyAlert';
import { usePermissions } from '@/hooks/usePermissions';
import { moneyReadLevel } from '@/lib/auth/money-read-level';

/** Mounted once in the admin shell so the ready alert fires on every screen. */
export function OrderReadyAlert({
  tenantId,
  adminUserId,
}: {
  tenantId: string;
  adminUserId?: string;
}) {
  // Lot 2 des roles : un poste de cuisine (ou sans droit) ne lit pas `orders`
  // et n'a aucune commande "a lui" a servir. Ni requete ni abonnement.
  const level = moneyReadLevel(usePermissions().levels);
  const readsOrders = level !== 'L3' && level !== 'L4';
  useOrderReadyAlert(tenantId, readsOrders ? adminUserId : undefined);
  return null;
}

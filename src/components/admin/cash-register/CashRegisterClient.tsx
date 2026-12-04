'use client';

import { useTranslations } from 'next-intl';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { usePermissions } from '@/hooks/usePermissions';
import type { CurrencyCode } from '@/types/admin.types';
import CashierPanel from './CashierPanel';
import ManagerCashPanel from './ManagerCashPanel';
import CashSessionHistory from './CashSessionHistory';
import ValidationCodeCard from './ValidationCodeCard';

interface CashRegisterClientProps {
  tenantId: string;
  currency: CurrencyCode;
}

/**
 * Ecran Caisse (lot 3). Le caissier (`cash.count`) ouvre et declare son
 * comptage SANS jamais voir l'attendu ; le gerant (`cash.close`) voit l'ecart,
 * demande un nouveau comptage et cloture. Les responsables y definissent leur
 * code de validation.
 */
export default function CashRegisterClient({ tenantId, currency }: CashRegisterClientProps) {
  const t = useTranslations('cashRegister');
  const { levels } = usePermissions();
  const canClose = levels['cash.close'] === 'full';
  const canCount = canClose || levels['cash.count'] === 'full';
  const canHoldCode =
    levels['orders.cancel'] === 'full' ||
    levels['orders.discount'] === 'full' ||
    levels['orders.refund'] === 'full';

  return (
    <div className="flex flex-col gap-4 pb-6">
      <AdminPageHeader title={t('title')} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {canCount && <CashierPanel tenantId={tenantId} currency={currency} canClose={canClose} />}
        {canClose && <ManagerCashPanel tenantId={tenantId} currency={currency} />}
        {canHoldCode && <ValidationCodeCard tenantId={tenantId} />}
      </div>
      {canClose && <CashSessionHistory tenantId={tenantId} currency={currency} />}
    </div>
  );
}

'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import type { MobileMoneyOrphanSms } from '@/services/mobile-money-review.service';
import { fcfa } from './MobileMoneyConfirmDialog';

/**
 * SMS recus sans declaration : le super administrateur y retrouve les autres
 * numeros de transaction d'un paiement fait en plusieurs envois.
 */
export function MobileMoneyOrphanList({ sms }: { sms: MobileMoneyOrphanSms[] }) {
  const t = useTranslations('admin.platform.mobileMoney');
  const locale = useLocale();
  if (sms.length === 0) return null;
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <h3 className="font-medium">{t('orphansTitle')}</h3>
          <p className="text-xs text-app-text-muted">{t('orphansHint')}</p>
        </div>
        <ul className="divide-y divide-app-border">
          {sms.map((o) => (
            <li key={o.transactionRef} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <span className="font-mono text-sm break-all">{o.transactionRef}</span>
              <span className="text-sm tabular-nums">{fcfa(o.amount)}</span>
              {o.conflict && <Badge variant="destructive">{t('orphanConflict')}</Badge>}
              {!o.balanceVerified && <Badge variant="warning">{t('orphanUnverified')}</Badge>}
              <span className="text-xs text-app-text-muted">
                {t('orphanFrom', { phone: o.payerMsisdn ?? '?' })},{' '}
                {new Date(o.receivedAt).toLocaleString(locale, {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

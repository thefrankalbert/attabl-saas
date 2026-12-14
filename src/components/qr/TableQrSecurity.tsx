'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, Loading03Icon, RefreshIcon } from '@hugeicons/core-free-icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemDescription } from '@/components/ui/item';
import { useToast } from '@/components/ui/use-toast';
import { actionRotateTableQr } from '@/app/actions/qr-orders';

interface TableQrSecurityProps {
  tenantId: string;
  /** Selected table, or undefined when the QR opens the menu without a table. */
  tableId?: string;
  /** False when the server cannot sign table QR codes (signing secret missing). */
  signingReady: boolean;
}

/**
 * D5 (audit 2026-12-03): a table QR carries a signed token. This block says
 * when the server cannot sign (no dine-in QR order possible), and renews the
 * selected table's QR: the printed one stops working for dine-in orders.
 */
export function TableQrSecurity({ tenantId, tableId, signingReady }: TableQrSecurityProps) {
  const t = useTranslations('qrCodes');
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const rotate = async () => {
    if (!tableId) return;
    setBusy(true);
    const res = await actionRotateTableQr(tenantId, tableId);
    setBusy(false);
    if (!res.success) {
      toast({ title: t('rotateError'), description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: t('rotateSuccess') });
    router.refresh();
  };

  if (!signingReady) {
    return (
      <Alert className="mt-3 border-status-warning bg-status-warning-bg [&>svg]:text-status-warning">
        <HugeiconsIcon size={16} icon={Alert02Icon} strokeWidth={1.5} />
        <AlertDescription className="text-status-warning">
          {t('signingUnavailable')}
        </AlertDescription>
      </Alert>
    );
  }
  if (!tableId) return null;

  return (
    <Item variant="outline" size="sm" className="mt-3">
      <ItemContent className="min-w-48">
        <ItemDescription className="line-clamp-none text-xs">{t('rotateHelp')}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[44px] shrink-0"
          disabled={busy}
          onClick={rotate}
        >
          {busy ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon size={16} icon={RefreshIcon} strokeWidth={1.5} />
          )}
          {t('rotateQr')}
        </Button>
      </ItemActions>
    </Item>
  );
}

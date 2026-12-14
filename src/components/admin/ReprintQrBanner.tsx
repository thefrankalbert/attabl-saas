'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Cancel01Icon, QrCode01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/hooks/usePermissions';

interface ReprintQrBannerProps {
  tenantSlug: string;
}

const seenKey = (tenantSlug: string) => `attabl_${tenantSlug}_qr_reimpression_vue`;

/**
 * D5 (audit 2026-12-03): table QR codes printed before the signature carry no
 * token and can no longer be used to eat in. The owner and the manager see this
 * banner until they open the QR codes page from it or close it (remembered on
 * this device). Read after mount: no localStorage during render (hydration).
 */
export default function ReprintQrBanner({ tenantSlug }: ReprintQrBannerProps) {
  const t = useTranslations('admin');
  const { postes } = usePermissions();
  const [visible, setVisible] = useState(false);
  const allowed = postes.includes('owner') || postes.includes('manager');

  useEffect(() => {
    if (!allowed) return;
    try {
      setVisible(localStorage.getItem(seenKey(tenantSlug)) !== '1');
    } catch {
      setVisible(true);
    }
  }, [allowed, tenantSlug]);

  if (!visible) return null;

  const markSeen = () => {
    try {
      localStorage.setItem(seenKey(tenantSlug), '1');
    } catch {
      // Stockage indisponible : le bandeau reviendra au prochain chargement.
    }
    setVisible(false);
  };

  return (
    <Alert role="status" className="mx-3 mt-4 w-auto sm:mx-5">
      <HugeiconsIcon icon={QrCode01Icon} size={16} strokeWidth={1.5} />
      <AlertTitle>{t('reprintQrTitle')}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-pretty">{t('reprintQrBody')}</span>
        <span className="flex shrink-0 items-center gap-2">
          <Button asChild size="sm" className="min-h-[44px]" onClick={markSeen}>
            <Link href={`/sites/${tenantSlug}/admin/qr-codes`}>{t('reprintQrAction')}</Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="min-h-[44px] min-w-[44px]"
            aria-label={t('reprintQrClose')}
            onClick={markSeen}
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  );
}

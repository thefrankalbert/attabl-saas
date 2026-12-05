'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Cancel01Icon, QrCode01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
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
    <div
      role="status"
      className="mx-3 mt-4 flex flex-col gap-3 rounded-xl border border-status-warning bg-status-warning-bg p-4 sm:mx-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <HugeiconsIcon
          icon={QrCode01Icon}
          size={20}
          strokeWidth={1.5}
          className="mt-0.5 shrink-0 text-status-warning"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-app-text">{t('reprintQrTitle')}</p>
          <p className="text-xs text-app-text-secondary">{t('reprintQrBody')}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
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
      </div>
    </div>
  );
}

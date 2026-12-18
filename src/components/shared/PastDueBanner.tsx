'use client';

import { CreditCardIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { logger } from '@/lib/logger';

/** `showManageCard`: faux pour qui n'est ni owner ni admin (le portail le refuse). */
export function PastDueBanner({ showManageCard = true }: { showManageCard?: boolean }) {
  const tc = useTranslations('common');
  const [loading, setLoading] = useState(false);
  // Les abonnements se paient par carte, chez Stripe seul (decision du
  // 2026-12-03): le portail Stripe est toujours la pour mettre la carte a jour.
  const canOpenPortal = showManageCard;

  const handleManageCard = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/billing-portal', { method: 'POST' });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (error) {
      logger.error('Failed to open billing portal', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Alert role="status" className="mx-3 mt-4 w-auto sm:mx-5">
      <HugeiconsIcon icon={CreditCardIcon} size={16} strokeWidth={1.5} />
      <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-pretty">{tc('pastDueBanner')}</span>
        {canOpenPortal && (
          <Button size="sm" onClick={handleManageCard} disabled={loading} className="shrink-0">
            {loading ? tc('loading') : tc('updateCard')}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

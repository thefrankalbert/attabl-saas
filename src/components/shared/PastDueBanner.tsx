'use client';

import { CreditCardIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { logger } from '@/lib/logger';

/**
 * `showManageCard`: faux pour qui n'est ni owner ni admin (le portail le refuse).
 * `cardPaymentOpen`: faux avec une cle Stripe de test en production; le message
 * renvoie alors au contact, la carte ne pouvant pas etre mise a jour.
 */
export function PastDueBanner({
  showManageCard = true,
  cardPaymentOpen = true,
}: {
  showManageCard?: boolean;
  cardPaymentOpen?: boolean;
}) {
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
    <div className="bg-status-warning/10 border-b border-status-warning/20 px-4 py-2.5 flex items-center justify-between gap-3">
      {/* Phrase entiere sur mobile: tronquee, la consigne (contacter, mettre a jour) disparaissait. */}
      <div className="flex items-center gap-2 min-w-0">
        <HugeiconsIcon
          icon={CreditCardIcon}
          size={16}
          strokeWidth={1.5}
          className="text-status-warning shrink-0"
        />
        <p className="text-xs sm:text-sm font-medium text-status-warning">
          {tc(cardPaymentOpen ? 'pastDueBanner' : 'pastDueBannerContact')}
        </p>
      </div>
      {canOpenPortal && (
        <Button
          variant="default"
          onClick={handleManageCard}
          disabled={loading}
          className="shrink-0 bg-status-warning-solid text-white text-xs font-bold px-3 py-1.5 rounded-lg hover:opacity-90 disabled:opacity-50 h-auto"
        >
          {loading ? tc('loading') : tc('pastDueBannerAction')}
        </Button>
      )}
    </div>
  );
}

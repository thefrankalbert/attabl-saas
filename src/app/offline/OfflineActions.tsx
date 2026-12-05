'use client';

import { useEffect } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { RefreshIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { PUBLIC_CTA_PRIMARY } from '@/components/shared/ErrorLayout';

// Page statique et sans i18n (voir page.tsx): textes en dur par conception.
export function OfflineActions() {
  // "La page se recharge toute seule" doit etre vrai: la page se recharge
  // d'elle-meme des que le navigateur annonce le retour du reseau.
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, []);

  return (
    <Button onClick={() => window.location.reload()} className={PUBLIC_CTA_PRIMARY}>
      <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
      Réessayer
    </Button>
  );
}

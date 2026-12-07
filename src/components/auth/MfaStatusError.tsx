'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { AuthCard } from './AuthCard';

/**
 * Affichee par /auth/mfa quand la lecture du statut du compte echoue: ni
 * activation de la double authentification (un compte ordinaire ne doit pas la
 * voir), ni passage vers la page visee (echec ferme). "Reessayer" relit le
 * serveur.
 */
export function MfaStatusError() {
  const t = useTranslations('mfa');
  const router = useRouter();

  return (
    <div className="w-full">
      <div className="mb-6">
        <h1 className="auth-serif auth-title mb-2">{t('statusErrorTitle')}</h1>
        <p className="text-[15px] text-[var(--secondary)]">{t('statusErrorSub')}</p>
      </div>
      <AuthCard>
        <Button type="button" className="auth-btn-primary w-full" onClick={() => router.refresh()}>
          {t('statusErrorRetry')}
        </Button>
      </AuthCard>
    </div>
  );
}

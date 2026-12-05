import { getTranslations } from 'next-intl/server';
import { PauseCircleIcon } from '@hugeicons/core-free-icons';
import { ErrorLayout } from '@/components/shared/ErrorLayout';

/**
 * Full-screen convive state shown when a storefront is closed (suspension,
 * freeze, lapsed trial past grace). The storefront shell is replaced by this
 * notice, so the text must hold for every reason: no "temporarily", and the
 * guest is sent to the staff. Server component - no interactivity.
 */
export async function StorefrontUnavailable() {
  const t = await getTranslations('tenant');

  return (
    <div className="h-dvh antialiased">
      <ErrorLayout
        variant="storefront"
        icon={PauseCircleIcon}
        title={t('suspendedTitle')}
        description={t('suspendedDesc')}
      />
    </div>
  );
}

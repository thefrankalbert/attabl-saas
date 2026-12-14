import Link from 'next/link';
import { Alert02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/**
 * `menuDaysLeft`: fin d'essai sans abonnement, la carte des convives reste
 * visible (lecture seule) ce nombre de jours. `null` pour tout autre gel.
 */
export function FrozenBanner({
  tenantSlug,
  menuDaysLeft = null,
  showPlansLink = true,
}: {
  tenantSlug: string;
  menuDaysLeft?: number | null;
  /** Faux pour qui ne peut pas ouvrir /subscription (le personnel). */
  showPlansLink?: boolean;
}) {
  const t = useTranslations('trial');
  return (
    <Alert variant="destructive" className="mx-3 mt-4 w-auto sm:mx-5">
      <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.5} />
      <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-pretty">
          {menuDaysLeft === null ? t('expired') : t('menuVisibleDaysLeft', { count: menuDaysLeft })}
        </span>
        {showPlansLink && (
          <Button asChild size="sm" className="shrink-0">
            <Link href={`/sites/${tenantSlug}/admin/subscription`}>{t('seePlans')}</Link>
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

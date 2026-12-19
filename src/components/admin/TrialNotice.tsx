'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Clock01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { usePermissions } from '@/hooks/usePermissions';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { getTrialDaysRemaining } from '@/lib/plans/features';
import { cn } from '@/lib/utils';

interface TrialNoticeProps {
  tenantSlug: string;
  trialEndsAt: string | null;
}

/**
 * Essai gratuit, dans la barre du haut: une pastille (Button + Popover shadcn)
 * au lieu d'un bandeau pleine largeur. Le detail (le restaurant nous contacte
 * pour payer: aucun moyen reel ouvert au 2026-12-19) et le bouton d'offre
 * sont dans le panneau.
 */
export function TrialNotice({ tenantSlug, trialEndsAt }: TrialNoticeProps) {
  const t = useTranslations('trial');
  const { levels } = usePermissions();
  const canOpenPlans = canOpenAdminSubPath('/subscription', levels);
  // Nulle cote serveur et a l'hydratation: aucun ecart de texte possible.
  const nowMs = useMinuteClock();
  if (nowMs === null) return null;

  // L'horloge est arrondie a la minute passee: sans la minute ajoutee, un essai
  // tout neuf de 14 jours s'annoncait "15 jours".
  const days = getTrialDaysRemaining(trialEndsAt, nowMs + 60_000);
  // Le personnel, qui ne peut pas payer, ne la voit qu'a l'approche de la fin.
  // Essai fini pendant que la page est ouverte: le prochain chargement dit la suite.
  if (days === 0 || (days > 3 && !canOpenPlans)) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            // Telephone: l'icone seule, pour laisser la place au nom du restaurant.
            'h-7 gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs max-sm:w-7 max-sm:px-0',
            days <= 1 && 'text-status-error',
            days === 2 && 'text-status-warning',
          )}
        >
          <HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.5} />
          <span className="max-sm:sr-only">{t('pill', { count: days })}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-72 gap-3 text-sm">
        <p className="font-medium text-pretty">
          {days <= 1 ? t('expiresToday') : t('daysRemaining', { count: days })}
        </p>
        <p className="text-pretty text-muted-foreground">{t('cardNotice')}</p>
        {canOpenPlans && (
          <Button asChild size="sm">
            <Link href={`/sites/${tenantSlug}/admin/subscription`} prefetch={false}>
              {t('choosePlan')}
            </Link>
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

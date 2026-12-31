'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  actionBanAdminUser,
  actionRestoreAdminUser,
  actionSoftDeleteAdminUser,
  actionUnbanAdminUser,
} from '@/app/actions/platform-admin';
import { posteLabelKey } from '@/lib/permission-catalogue-ui';
import { toPostes } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import type { PlatformUserRow } from '@/types/platform-admin.types';
import type { ConfirmActionState } from './ConfirmActionDialog';
import { DISCRET } from './espace/morceaux';
import type { RunAction } from './tenant-confirms';

const GESTE = cn(DISCRET, 'h-8 text-xs max-lg:h-11 max-sm:flex-1 max-lg:text-[13px]');

/** Les comptes d'un restaurant : bloquer, supprimer, restaurer. */
export function TenantUsers({
  users,
  isPending,
  run,
  onConfirm,
}: {
  users: PlatformUserRow[];
  isPending: boolean;
  run: RunAction;
  onConfirm: (state: ConfirmActionState) => void;
}) {
  const t = useTranslations('admin.platform');
  const tu = useTranslations('users');

  function userStatusBadge(u: PlatformUserRow) {
    if (u.deleted_at) return <Badge variant="destructive">{t('userDeleted')}</Badge>;
    // B77: deux etats distincts. Bloque par la plateforme (banned_at) se debloque
    // ici; desactive par son restaurant ne se reactive que par le restaurant.
    if (u.banned_at) return <Badge variant="warning">{t('userBanned')}</Badge>;
    if (!u.is_active) return <Badge variant="warning">{t('userDeactivated')}</Badge>;
    return <Badge variant="success">{t('userActive')}</Badge>;
  }

  return (
    <ul className="flex flex-col">
      {users.length === 0 ? (
        <li className="pb-2 text-[13px] text-app-text-muted">{t('noUsers')}</li>
      ) : (
        users.map((u) => (
          <li
            key={u.id}
            className="flex flex-col gap-2 border-t border-foreground/[0.08] py-2.5 last:pb-0 sm:flex-row sm:items-center sm:justify-between dark:border-foreground/[0.06]"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="truncate text-[13px] max-md:text-sm"
                  title={u.email}
                  data-troncature-voulue=""
                >
                  {u.email}
                </span>
                <span className="shrink-0">{userStatusBadge(u)}</span>
              </div>
              <span className="text-xs text-app-text-muted">
                {/* Libelles des postes, pas leurs codes. */}
                {u.postes?.length
                  ? toPostes(u.postes)
                      .map((poste) => tu(posteLabelKey(poste)))
                      .join(' + ')
                  : '-'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {u.banned_at ? (
                !u.deleted_at && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className={GESTE}
                    disabled={isPending}
                    onClick={() => run(() => actionUnbanAdminUser(u.id))}
                  >
                    {t('unbanUser')}
                  </Button>
                )
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className={GESTE}
                  disabled={isPending}
                  onClick={() =>
                    onConfirm({
                      title: t('confirmBanTitle'),
                      description: t('confirmBanDesc', { email: u.email }),
                      confirmLabel: t('banUser'),
                      destructive: true,
                      withReason: true,
                      onConfirm: (reason) => run(() => actionBanAdminUser(u.id, reason)),
                    })
                  }
                >
                  {t('banUser')}
                </Button>
              )}
              {u.deleted_at ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className={GESTE}
                  disabled={isPending}
                  onClick={() => run(() => actionRestoreAdminUser(u.id))}
                >
                  {t('restoreUser')}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(GESTE, 'text-status-error hover:text-status-error')}
                  disabled={isPending}
                  onClick={() =>
                    onConfirm({
                      title: t('confirmDeleteUserTitle'),
                      description: t('confirmDeleteUserDesc', {
                        email: u.email,
                      }),
                      confirmLabel: t('deleteUser'),
                      destructive: true,
                      withReason: true,
                      onConfirm: (reason) => run(() => actionSoftDeleteAdminUser(u.id, reason)),
                    })
                  }
                >
                  {t('deleteUser')}
                </Button>
              )}
            </div>
          </li>
        ))
      )}
    </ul>
  );
}

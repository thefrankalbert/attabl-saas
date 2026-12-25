'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Activity01Icon,
  Cancel01Icon,
  Key01Icon,
  MoreVerticalIcon,
  PencilEdit01Icon,
  SecurityCheckIcon,
  Tick02Icon,
  UserGroupIcon,
  UserRemove01Icon,
  WhatsappIcon,
} from '@hugeicons/core-free-icons';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { getPostesConfig } from '@/lib/role-config';
import { canActOnMember, type TeamActor } from '@/lib/auth/poste-authority';
import { getEffectiveLevels, type PosteOverrides } from '@/lib/permissions';
import { buildContactWhatsAppUrl } from '@/lib/invite-whatsapp';
import type { AdminUser } from '@/types/admin.types';

interface UsersTableProps {
  users: AdminUser[];
  /** L'acteur (ligne de membre et droits effectifs), pour `canActOnMember`. */
  actor: TeamActor;
  /** Reglages du restaurant par poste: les droits effectifs de chaque membre. */
  posteOverrides: PosteOverrides;
  canManageUsers: boolean;
  onToggleStatus: (user: AdminUser) => Promise<void>;
  onDeleteUser: (userId: string) => Promise<void>;
  onEditUser?: (user: AdminUser) => void;
  onEditPermissions?: (user: AdminUser) => void;
  /** Lot 3 : le proprietaire efface le code de validation d'un membre. */
  onClearCode?: (user: AdminUser) => void;
}

// --- Component ---------------------------------------------

export default function UsersTable({
  users,
  actor,
  posteOverrides,
  canManageUsers,
  onToggleStatus,
  onDeleteUser,
  onEditUser,
  onEditPermissions,
  onClearCode,
}: UsersTableProps) {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const locale = useLocale();
  const timeZone = useTimeZone();

  return (
    <Card className="overflow-hidden">
      {users.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={HEAD_CLS}>{t('colMember')}</TableHead>
              <TableHead className={`${HEAD_CLS} hidden sm:table-cell`}>{t('colPostes')}</TableHead>
              <TableHead className={`${HEAD_CLS} hidden md:table-cell`}>
                {t('colLastLogin')}
              </TableHead>
              <TableHead className={HEAD_CLS}>
                <span className="sr-only">{tc('actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => {
              const badges = getPostesConfig(user.postes, t);
              // Lot 4 : numero de CONTACT donne par le membre (jamais un identifiant).
              const whatsappUrl = buildContactWhatsAppUrl(user.phone);
              const canAct =
                canManageUsers &&
                canActOnMember(actor, {
                  id: user.id,
                  postes: user.postes ?? [],
                  levels: getEffectiveLevels(
                    { postes: user.postes ?? [], permission_overrides: user.permission_overrides },
                    posteOverrides,
                  ),
                });
              return (
                <TableRow key={user.id} className={cn(!user.is_active && 'opacity-60')}>
                  <TableCell className={CELL_CLS}>
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar className="size-9 shrink-0 border border-app-border">
                        <AvatarFallback>{user.full_name?.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          <p
                            className="max-w-[14rem] truncate text-[13px] font-medium text-app-text"
                            title={user.full_name ?? undefined}
                            data-troncature-voulue=""
                          >
                            {user.full_name}
                          </p>
                          {!user.is_active && <Badge variant="muted">{t('inactive')}</Badge>}
                        </div>
                        <p
                          className="max-w-[14rem] truncate text-xs text-app-text-muted"
                          title={user.email}
                          data-troncature-voulue=""
                        >
                          {user.email}
                        </p>
                        {user.phone && whatsappUrl && (
                          <Button
                            asChild
                            variant="link"
                            className="h-auto min-h-[28px] justify-start gap-1 p-0 text-xs font-normal text-app-text-secondary underline-offset-2 hover:text-app-text hover:underline"
                          >
                            <a
                              href={whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={t('contactOnWhatsApp', { phone: user.phone })}
                            >
                              <HugeiconsIcon
                                icon={WhatsappIcon}
                                strokeWidth={1.5}
                                size={14}
                                className="shrink-0"
                              />
                              {user.phone}
                            </a>
                          </Button>
                        )}
                        {/* Numero sans indicatif : pas de lien wa.me qui n'aboutirait pas. */}
                        {user.phone && !whatsappUrl && (
                          <p className="truncate text-xs text-app-text-secondary">{user.phone}</p>
                        )}
                        {/* Phone: the postes sit under the email. Beside it, the badge
                          squeezed the name and email down to a single letter. */}
                        <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
                          {badges.map((badge) => (
                            <Badge key={badge.label} variant="outline">
                              {badge.label}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className={`${CELL_CLS} hidden whitespace-normal sm:table-cell`}>
                    <div className="flex max-w-[16rem] flex-wrap gap-1">
                      {badges.map((badge) => (
                        <Badge key={badge.label} variant="outline">
                          {badge.label}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className={`${CELL_CLS} hidden text-app-text-muted md:table-cell`}>
                    {user.last_login_at || user.last_login ? (
                      <span className="flex items-center gap-1">
                        <HugeiconsIcon icon={Activity01Icon} strokeWidth={1.5} size={12} />
                        {new Date((user.last_login_at || user.last_login)!).toLocaleDateString(
                          locale,
                          {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone,
                          },
                        )}
                      </span>
                    ) : (
                      <span>{t('neverLoggedIn')}</span>
                    )}
                  </TableCell>
                  <TableCell className={`${CELL_CLS} text-right`}>
                    {/* Meme regle que le serveur (canActOnMember): aucune action sur le
                      proprietaire, sur soi-meme ni sur un pair. Supprimer le
                      dernier membre supprimerait le restaurant. */}
                    {canAct && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tc('moreOptions')}
                            className="size-8"
                          >
                            <HugeiconsIcon icon={MoreVerticalIcon} strokeWidth={1.5} size={16} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>{tc('actions')}</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {onEditUser && (
                            <DropdownMenuItem onClick={() => onEditUser(user)}>
                              <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} size={16} />
                              {t('editUser')}
                            </DropdownMenuItem>
                          )}
                          {onEditPermissions && (
                            <DropdownMenuItem onClick={() => onEditPermissions(user)}>
                              <HugeiconsIcon icon={SecurityCheckIcon} strokeWidth={1.5} size={16} />
                              {t('editPermissions')}
                            </DropdownMenuItem>
                          )}
                          {onClearCode && (
                            <DropdownMenuItem onClick={() => onClearCode(user)}>
                              <HugeiconsIcon icon={Key01Icon} strokeWidth={1.5} size={16} />
                              {t('clearValidationCode')}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => onToggleStatus(user)}>
                            <HugeiconsIcon
                              icon={user.is_active ? UserRemove01Icon : Tick02Icon}
                              strokeWidth={1.5}
                              size={16}
                            />
                            {user.is_active ? t('deactivate') : t('activate')}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-status-error focus:text-status-error"
                            onClick={() => onDeleteUser(user.id)}
                          >
                            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} size={16} />
                            {tc('delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <AdminEmptyState
          icon={UserGroupIcon}
          title={t('emptyState')}
          description={t('emptyStateDesc')}
          className="border-0"
        />
      )}
    </Card>
  );
}

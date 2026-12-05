'use client';

import {
  UserX,
  MoreVertical,
  Check,
  X,
  Activity,
  Pencil,
  ShieldCheck,
  KeyRound,
  MessageCircle,
} from 'lucide-react';
import { useTranslations, useLocale } from 'next-intl';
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

  return (
    <div className="bg-app-card border border-app-border rounded-xl overflow-hidden">
      <div className="divide-y divide-app-border">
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
            <div
              key={user.id}
              className={cn(
                'p-4 flex items-center justify-between gap-3 hover:bg-app-hover transition-colors',
                !user.is_active && 'opacity-60 bg-app-elevated',
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <Avatar className="h-10 w-10 shrink-0 border">
                  <AvatarFallback>{user.full_name?.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p
                      className="truncate font-medium text-app-text"
                      title={user.full_name ?? undefined}
                    >
                      {user.full_name}
                    </p>
                    {!user.is_active && (
                      <Badge variant="destructive" className="h-5 shrink-0 px-1.5 text-[10px]">
                        {t('inactive')}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm text-app-text-secondary" title={user.email}>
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
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" />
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
                      <span
                        key={badge.label}
                        className="inline-flex items-center gap-1.5 rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]"
                      >
                        <badge.icon className="w-3.5 h-3.5" />
                        {badge.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-6">
                <div className="hidden max-w-[16rem] flex-wrap justify-end gap-1 sm:flex">
                  {badges.map((badge) => (
                    <span
                      key={badge.label}
                      className="inline-flex items-center gap-1.5 rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]"
                    >
                      <badge.icon className="w-3.5 h-3.5" />
                      {badge.label}
                    </span>
                  ))}
                </div>

                <div className="hidden md:block text-xs text-app-text-muted">
                  {user.last_login_at || user.last_login ? (
                    <span className="flex items-center gap-1">
                      <Activity className="w-3 h-3" />{' '}
                      {new Date((user.last_login_at || user.last_login)!).toLocaleDateString(
                        locale,
                        { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' },
                      )}
                    </span>
                  ) : (
                    <span>{t('neverLoggedIn')}</span>
                  )}
                </div>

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
                        className="h-8 w-8"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>{tc('actions')}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {onEditUser && (
                        <DropdownMenuItem onClick={() => onEditUser(user)}>
                          <Pencil className="w-4 h-4 mr-2" />
                          {t('editUser')}
                        </DropdownMenuItem>
                      )}
                      {onEditPermissions && (
                        <DropdownMenuItem onClick={() => onEditPermissions(user)}>
                          <ShieldCheck className="w-4 h-4 mr-2" />
                          {t('editPermissions')}
                        </DropdownMenuItem>
                      )}
                      {onClearCode && (
                        <DropdownMenuItem onClick={() => onClearCode(user)}>
                          <KeyRound className="w-4 h-4 mr-2" />
                          {t('clearValidationCode')}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => onToggleStatus(user)}>
                        {user.is_active ? (
                          <UserX className="w-4 h-4 mr-2" />
                        ) : (
                          <Check className="w-4 h-4 mr-2" />
                        )}
                        {user.is_active ? t('deactivate') : t('activate')}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-[var(--destructive)] focus:text-[var(--destructive)]"
                        onClick={() => onDeleteUser(user.id)}
                      >
                        <X className="w-4 h-4 mr-2" />
                        {tc('delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          );
        })}
        {users.length === 0 && (
          <div className="p-12 text-center text-app-text-secondary">{t('emptyState')}</div>
        )}
      </div>
    </div>
  );
}

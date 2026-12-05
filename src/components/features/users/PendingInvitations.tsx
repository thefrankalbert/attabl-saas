'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  Clock01Icon,
  Loading03Icon,
  Mail01Icon,
  RefreshIcon,
  WhatsappIcon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { getPostesConfig } from '@/lib/role-config';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { canManageInvitationRights, type TeamActor } from '@/lib/auth/poste-authority';
import { getEffectiveLevels, type PosteOverrides } from '@/lib/permissions';
import type { Invitation } from '@/types/invitation.types';
import type { LinkInvitationState } from '@/hooks/useLinkInvitation';
import { timeAgo, timeUntil } from '@/hooks/useUsersData';

interface PendingInvitationsProps {
  /** L'acteur et les reglages du restaurant, pour la regle par ligne. */
  actor: Pick<TeamActor, 'isOwner' | 'levels'>;
  posteOverrides: PosteOverrides;
  pendingOnly: Invitation[];
  loadingInvitations: boolean;
  resendingId: string | null;
  cancellingId: string | null;
  onResend: (invitationId: string) => Promise<void>;
  onCancel: (invitationId: string) => Promise<void>;
  /** Lot 4 : lien WhatsApp en attente, "Nouveau lien" (l'ancien meurt). */
  link: Pick<LinkInvitationState, 'regeneratingId' | 'handleRegenerate'>;
}

// --- Component ---------------------------------------------

export default function PendingInvitations({
  actor,
  posteOverrides,
  pendingOnly,
  loadingInvitations,
  resendingId,
  cancellingId,
  onResend,
  onCancel,
  link,
}: PendingInvitationsProps) {
  const t = useTranslations('users');
  const expiryLabel = (expiresAt: string): string => {
    const left = timeUntil(expiresAt, t);
    return left ? t('expiresIn', { time: left }) : t('invitationExpired');
  };

  return (
    <SectionCard icon={Mail01Icon} title={t('pendingInvitationsTitle')} headingLevel="h2">
      {loadingInvitations ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : pendingOnly.length === 0 ? (
        <AdminEmptyState
          compact
          icon={Mail01Icon}
          title={t('noPendingInvitations')}
          description={t('noPendingInvitationsDesc')}
        />
      ) : (
        <div className="divide-y divide-app-border">
          {pendingOnly.map((invitation) => {
            const badges = getPostesConfig(invitation.postes, t);
            // Meme regle que les deux routes (`canManageInvitation`): pas de
            // bouton qui finirait en refus.
            const canManage = canManageInvitationRights(
              actor,
              getEffectiveLevels(
                {
                  postes: invitation.postes,
                  permission_overrides: invitation.permission_overrides,
                },
                posteOverrides,
              ),
            );
            // Lot 4 : un lien WhatsApp n'a pas d'adresse ; on montre le prenom
            // prevu, et "Nouveau lien" remplace "Renvoyer".
            const isLink = invitation.canal === 'lien';
            const busy = isLink
              ? link.regeneratingId === invitation.id
              : resendingId === invitation.id;
            return (
              <div
                key={invitation.id}
                data-testid="invitation-row"
                className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                {/* Telephone: les boutons passent SOUS le texte. Sur une seule
                    ligne a 375 px, "Annuler" sortait de la carte (coupe a "A"). */}
                <div className="min-w-0 space-y-1">
                  <p className="flex items-center gap-2 truncate text-[13px] font-medium text-app-text">
                    <HugeiconsIcon
                      icon={isLink ? WhatsappIcon : Mail01Icon}
                      strokeWidth={1.5}
                      size={16}
                      className="shrink-0 text-app-text-muted"
                    />
                    <span className="truncate">
                      {isLink ? invitation.prenom_prevu || t('linkPendingLabel') : invitation.email}
                    </span>
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-app-text-muted">
                    {badges.map((badge) => (
                      <Badge key={badge.label} variant="outline">
                        {badge.label}
                      </Badge>
                    ))}
                    <span>{t('sentAgo', { time: timeAgo(invitation.created_at, t) })}</span>
                    <span className="flex items-center gap-1">
                      <HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} size={12} />
                      {expiryLabel(invitation.expires_at)}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        isLink
                          ? link.handleRegenerate(invitation.id, invitation.prenom_prevu)
                          : onResend(invitation.id)
                      }
                      disabled={busy}
                    >
                      <HugeiconsIcon
                        icon={busy ? Loading03Icon : RefreshIcon}
                        strokeWidth={1.5}
                        size={16}
                        className={busy ? 'animate-spin motion-reduce:animate-none' : undefined}
                      />
                      {isLink ? t('linkNew') : t('resend')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-status-error hover:bg-status-error-bg hover:text-status-error"
                      onClick={() => onCancel(invitation.id)}
                      disabled={cancellingId === invitation.id}
                    >
                      <HugeiconsIcon
                        icon={cancellingId === invitation.id ? Loading03Icon : Cancel01Icon}
                        strokeWidth={1.5}
                        size={16}
                        className={
                          cancellingId === invitation.id
                            ? 'animate-spin motion-reduce:animate-none'
                            : undefined
                        }
                      />
                      {t('cancel')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

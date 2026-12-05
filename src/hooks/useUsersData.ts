'use client';

import { useState, useEffect, useCallback } from 'react';
import { actionDeleteAdminUser, actionUpdateAdminUser } from '@/app/actions/admin';
import { useToast } from '@/components/ui/use-toast';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import { usePermissions } from '@/hooks/usePermissions';
import type { AdminUser } from '@/types/admin.types';
import type { StaffPoste } from '@/types/permission.types';
import type { Invitation } from '@/types/invitation.types';

// --- Types -------------------------------------------------

/**
 * Async confirmation callback - typically from useConfirmDialog.
 * Returns true when the user confirms, false otherwise. We keep the signature
 * narrow (message string only) so callers can plug any dialog implementation.
 */
type ConfirmFn = (message: string) => Promise<boolean>;

export interface UseUsersDataParams {
  tenantId: string;
  initialUsers: AdminUser[];
  /** Required: no-window.confirm fallback to avoid the native prompt. */
  confirm: ConfirmFn;
  /** Postes coches dans une nouvelle invitation par e-mail (et apres un envoi). */
  defaultInvitePostes: StaffPoste[];
}

export interface UseUsersDataReturn {
  users: AdminUser[];
  canManageUsers: boolean;
  /** Proprietaire seulement: il est le seul a regler des droits. */
  canEditPermissions: boolean;

  // Modal state
  isModalOpen: boolean;
  setIsModalOpen: (open: boolean) => void;

  // Invitation form state
  inviteEmail: string;
  setInviteEmail: (email: string) => void;
  /** Postes de l'invitation (au moins un, cumul possible). */
  invitePostes: StaffPoste[];
  setInvitePostes: (postes: StaffPoste[]) => void;
  inviting: boolean;
  /** Message du dernier refus d'invitation pour limite de plan (bandeau). */
  planLimitMessage: string | null;
  /** Affiche le bandeau de limite du plan (refus d'un lien WhatsApp, lot 4). */
  showPlanLimit: (message: string) => void;

  // Pending invitations
  pendingInvitations: Invitation[];
  loadingInvitations: boolean;
  resendingId: string | null;
  cancellingId: string | null;
  pendingOnly: Invitation[];

  /** Recharge les invitations en attente. */
  refreshInvitations: () => void;

  // Actions
  handleSendInvitation: () => Promise<void>;
  handleResendInvitation: (invitationId: string) => Promise<void>;
  handleCancelInvitation: (invitationId: string) => Promise<void>;
  handleDeleteUser: (userId: string) => Promise<void>;
  handleToggleStatus: (user: AdminUser) => Promise<void>;
}

// --- Helpers -----------------------------------------------

/**
 * Bare durations ("2 jours", "3 heures"): the sentence around them
 * ("Envoyee il y a {time}", "Expire dans {time}") carries the direction.
 * Keys live in the `users` namespace.
 */
function formatDuration(
  diffMs: number,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) return t('durationLessThanHour');
  if (diffHours < 24) return t('durationHours', { count: diffHours });
  return t('durationDays', { count: Math.floor(diffHours / 24) });
}

export function timeAgo(
  dateStr: string,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  return formatDuration(Date.now() - new Date(dateStr).getTime(), t);
}

/** Time left before `dateStr`, or null once it has passed. */
export function timeUntil(
  dateStr: string,
  t: (key: string, values?: Record<string, number>) => string,
): string | null {
  const diffMs = new Date(dateStr).getTime() - Date.now();
  return diffMs <= 0 ? null : formatDuration(diffMs, t);
}

// --- Hook --------------------------------------------------

/**
 * Vrai quand l'API dit explicitement que le courriel n'est PAS parti
 * (`emailSent: false`). La ligne d'invitation existe quand meme: on previent
 * l'administrateur, qui peut renvoyer, au lieu d'annoncer un envoi.
 */
function reportsEmailNotSent(data: unknown): boolean {
  return (
    !!data &&
    typeof data === 'object' &&
    'emailSent' in data &&
    (data as { emailSent: unknown }).emailSent === false
  );
}

export function useUsersData({
  tenantId,
  initialUsers,
  confirm,
  defaultInvitePostes,
}: UseUsersDataParams): UseUsersDataReturn {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const { toast } = useToast();

  const [users, setUsers] = useState<AdminUser[]>(initialUsers);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Invitation form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePostes, setInvitePostes] = useState<StaffPoste[]>(defaultInvitePostes);
  const [inviting, setInviting] = useState(false);
  const [planLimitMessage, setPlanLimitMessage] = useState<string | null>(null);

  // Pending invitations state
  const [pendingInvitations, setPendingInvitations] = useState<Invitation[]>([]);
  const [loadingInvitations, setLoadingInvitations] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Meme regle que le serveur (check-tenant-admin + invitations): le droit
  // `team.manage` decide seul, et le proprietaire peut le retirer.
  const { can, isOwner } = usePermissions();
  const canManageUsers = can('team.manage');
  // Le reglage par personne prime sur tout le reste: seul le proprietaire le
  // pose (decision du 2026-11-09).
  const canEditPermissions = isOwner;

  // Fetch pending invitations
  const fetchInvitations = useCallback(async () => {
    setLoadingInvitations(true);
    try {
      const response = await fetch(`/api/invitations`);
      if (!response.ok) {
        throw new Error('Erreur lors du chargement des invitations');
      }
      const data = (await response.json()) as {
        invitations?: Invitation[];
      };
      if (Array.isArray(data.invitations)) {
        setPendingInvitations(data.invitations);
      }
    } catch (e: unknown) {
      logger.error('Failed to fetch invitations', e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingInvitations(false);
    }
  }, []);

  useEffect(() => {
    if (!canManageUsers) return undefined;
    const timeoutId = setTimeout(() => {
      void fetchInvitations();
    }, 0);
    return () => clearTimeout(timeoutId);
  }, [canManageUsers, fetchInvitations]);

  // Handle invitation send
  const handleSendInvitation = async () => {
    if (!inviteEmail) {
      toast({ title: t('emailRequired'), variant: 'destructive' });
      return;
    }
    if (invitePostes.length === 0) {
      toast({ title: t('posteRequired'), variant: 'destructive' });
      return;
    }

    setInviting(true);
    try {
      const response = await fetch('/api/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail, postes: invitePostes }),
      });

      if (!response.ok) {
        // Limite de debit: message traduit, pas le texte brut du serveur.
        if (response.status === 429) throw new Error(te('rateLimited'));
        const errorData: unknown = await response.json();
        const errorMessage =
          errorData && typeof errorData === 'object' && 'error' in errorData
            ? String((errorData as { error: string }).error)
            : tc('unknownError');
        // Limite du plan: le refus vient du serveur, le bandeau propose le
        // plan superieur (decision du proprietaire du 2026-11-21).
        if (
          errorData &&
          typeof errorData === 'object' &&
          (errorData as { code?: string }).code === 'PLAN_LIMIT'
        ) {
          setPlanLimitMessage(errorMessage);
          setIsModalOpen(false);
          return;
        }
        throw new Error(errorMessage);
      }

      // The invitation row is created even if the email failed to send; the API
      // reports emailSent so we warn the admin (who can resend) instead of
      // wrongly claiming the email left.
      const emailSent = !reportsEmailNotSent(await response.json());
      toast(
        emailSent
          ? { title: t('inviteSentTo', { email: inviteEmail }) }
          : { title: t('inviteEmailNotSent'), variant: 'destructive' },
      );
      setInviteEmail('');
      setInvitePostes(defaultInvitePostes);
      setIsModalOpen(false);
      void fetchInvitations();
    } catch (e: unknown) {
      toast({
        title: tc('error'),
        description: e instanceof Error ? e.message : tc('unknownError'),
        variant: 'destructive',
      });
    } finally {
      setInviting(false);
    }
  };

  // Handle resend invitation
  const handleResendInvitation = async (invitationId: string) => {
    setResendingId(invitationId);
    try {
      const response = await fetch(`/api/invitations/${invitationId}/resend`, {
        method: 'POST',
      });

      if (!response.ok) {
        throw new Error(response.status === 429 ? te('rateLimited') : tc('unknownError'));
      }

      // Meme regle que l'invitation: ne pas annoncer un envoi qui n'a pas eu lieu.
      toast(
        reportsEmailNotSent(await response.json())
          ? { title: t('inviteEmailNotSent'), variant: 'destructive' }
          : { title: t('invitationResent') },
      );
      void fetchInvitations();
    } catch (e: unknown) {
      toast({
        title: tc('error'),
        description: e instanceof Error ? e.message : tc('unknownError'),
        variant: 'destructive',
      });
    } finally {
      setResendingId(null);
    }
  };

  // Handle cancel invitation
  const handleCancelInvitation = async (invitationId: string) => {
    setCancellingId(invitationId);
    try {
      const response = await fetch(`/api/invitations/${invitationId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error(response.status === 429 ? te('rateLimited') : tc('unknownError'));
      }

      toast({ title: t('invitationCancelled') });
      void fetchInvitations();
    } catch (e: unknown) {
      toast({
        title: tc('error'),
        description: e instanceof Error ? e.message : tc('unknownError'),
        variant: 'destructive',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    // La cle `users.confirmDeleteUser` n'existe pas (elle vit sous `platform`):
    // la boite affichait le nom de la cle au lieu d'une question.
    const ok = await confirm(t('confirmDelete'));
    if (!ok) return;

    try {
      const result = await actionDeleteAdminUser(tenantId, userId);
      if (result.error) throw new Error(result.error);

      setUsers((prev) => prev.filter((u) => u.id !== userId));
      toast({ title: t('userDeleted') });
    } catch (e: unknown) {
      toast({
        title: tc('error'),
        description: e instanceof Error ? e.message : tc('unknownError'),
        variant: 'destructive',
      });
    }
  };

  const handleToggleStatus = async (user: AdminUser) => {
    try {
      const newStatus = !user.is_active;
      const result = await actionUpdateAdminUser(tenantId, user.id, { is_active: newStatus });
      if (result.error) throw new Error(result.error);

      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, is_active: newStatus } : u)));
      toast({ title: newStatus ? t('userActivated') : t('userDeactivated') });
    } catch (e: unknown) {
      toast({
        title: tc('error'),
        description: e instanceof Error ? e.message : tc('unknownError'),
        variant: 'destructive',
      });
    }
  };

  const pendingOnly = pendingInvitations.filter((inv) => inv.status === 'pending');

  return {
    users,
    canManageUsers,
    canEditPermissions,

    isModalOpen,
    setIsModalOpen,

    inviteEmail,
    setInviteEmail,
    invitePostes,
    setInvitePostes,
    inviting,
    planLimitMessage,
    showPlanLimit: setPlanLimitMessage,

    pendingInvitations,
    loadingInvitations,
    resendingId,
    cancellingId,
    pendingOnly,
    refreshInvitations: () => void fetchInvitations(),

    handleSendInvitation,
    handleResendInvitation,
    handleCancelInvitation,
    handleDeleteUser,
    handleToggleStatus,
  };
}

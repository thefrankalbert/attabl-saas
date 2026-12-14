'use client';

import { useState, useCallback, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, UserAdd01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { useUsersData } from '@/hooks/useUsersData';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import { useToast } from '@/components/ui/use-toast';
import UsersTable from '@/components/features/users/UsersTable';
import UserForm from '@/components/features/users/UserForm';
import UserPermissionsDialog from '@/components/features/users/UserPermissionsDialog';
import PendingInvitations from '@/components/features/users/PendingInvitations';
import LinkInviteResult from '@/components/features/users/LinkInviteResult';
import { useLinkInvitation } from '@/hooks/useLinkInvitation';
import RoleGuard from '@/components/admin/RoleGuard';
import { ListPagination } from '@/components/admin/ListPagination';
import { PlanLimitBanner } from '@/components/admin/PlanLimitBanner';
import type { ServerListPagination } from '@/lib/pagination';
import {
  actionUpdateAdminUser,
  actionResetUserPassword,
  actionUpdateUserEmail,
} from '@/app/actions/admin';
import PostesPicker from '@/components/features/users/PostesPicker';
import TeamStarterCard from '@/components/features/users/TeamStarterCard';
import { posteParDefaut } from '@/lib/postes-de-depart';
import { usePermissions } from '@/hooks/usePermissions';
import { actionClearMemberCode } from '@/app/actions/manager-code';
import { canGrantPostes } from '@/lib/auth/poste-authority';
import type { PosteOverrides } from '@/lib/permissions';
import type { AdminUser } from '@/types/admin.types';
import { STAFF_POSTES, type StaffPoste } from '@/types/permission.types';

// --- Types -------------------------------------------------

interface UsersClientProps {
  tenantId: string;
  /** `admin_users.id` du membre connecte dans ce restaurant. */
  currentAdminUserId: string;
  initialUsers: AdminUser[];
  /** Reglages du restaurant par poste (`poste_permissions`). */
  posteOverrides?: PosteOverrides;
  serverListPagination?: ServerListPagination;
  /** Postes de depart de l'etablissement (type et taille), vide si non repondu. */
  suggestedPostes?: StaffPoste[];
  /** Le proprietaire a repondu "1 ou 2" : il gere seul. */
  soloTeam?: boolean;
}

const EMPTY_POSTE_OVERRIDES: PosteOverrides = {};
const NO_POSTES: StaffPoste[] = [];

// --- Main Component ----------------------------------------

export default function UsersClient({
  tenantId,
  currentAdminUserId,
  initialUsers,
  posteOverrides = EMPTY_POSTE_OVERRIDES,
  serverListPagination,
  suggestedPostes = NO_POSTES,
  soloTeam = false,
}: UsersClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const { toast } = useToast();
  const { isOwner, levels } = usePermissions();

  // Lot 3 : code de validation oublie ou membre parti. La base verifie que
  // l'appelant est proprietaire et journalise l'effacement.
  const handleClearCode = async (member: AdminUser) => {
    const res = await actionClearMemberCode(tenantId, member.id);
    if (!res.success) {
      toast({ title: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: res.cleared ? t('validationCodeCleared') : t('validationCodeNone') });
  };
  // Meme regle que le serveur (`canGrantPostes`): on ne propose que les postes
  // que l'acteur peut donner.
  const grantablePostes = useMemo(
    () => STAFF_POSTES.filter((poste) => canGrantPostes(levels, [poste], posteOverrides)),
    [levels, posteOverrides],
  );
  // Postes de depart que l'acteur peut donner (meme regle que le serveur), et
  // poste coche par defaut dans une nouvelle invitation.
  const suggestedGrantable = useMemo(
    () => suggestedPostes.filter((p) => grantablePostes.includes(p)),
    [suggestedPostes, grantablePostes],
  );
  const defaultPostes = useMemo(
    () => posteParDefaut(suggestedPostes, grantablePostes),
    [suggestedPostes, grantablePostes],
  );
  const { confirm, Dialog: ConfirmDialog } = useConfirmDialog();
  const useServerPagination = !!serverListPagination;

  const handlePageChange = useCallback(
    (pageIndex: number) => {
      if (!useServerPagination) {
        return;
      }
      const params = new URLSearchParams();
      if (pageIndex > 0) {
        params.set('page', String(pageIndex + 1));
      }
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [useServerPagination, router, pathname],
  );

  const listPage = useMemo(() => {
    if (!serverListPagination) {
      return 0;
    }
    const maxPage = Math.max(
      0,
      Math.ceil(serverListPagination.total / serverListPagination.pageSize) - 1,
    );
    return Math.min(serverListPagination.page - 1, maxPage);
  }, [serverListPagination]);

  // Wrap the hook-local dialog to expose the narrow "message -> Promise<boolean>"
  // shape that useUsersData expects, without leaking shadcn internals into the hook.
  const confirmWithMessage = useCallback(
    (message: string) =>
      confirm({
        title: tc('delete'),
        description: message,
        confirmLabel: tc('delete'),
        cancelLabel: tc('cancel'),
        destructive: true,
      }),
    [confirm, tc],
  );

  const data = useUsersData({
    tenantId,
    initialUsers,
    confirm: confirmWithMessage,
    defaultInvitePostes: defaultPostes,
  });

  const link = useLinkInvitation({
    // Lot 4 : lien WhatsApp
    onChanged: data.refreshInvitations,
    onPlanLimit: data.showPlanLimit,
    closeInviteModal: () => data.setIsModalOpen(false),
    defaultPostes,
  });

  // Ouvre l'invitation avec les postes remis a zero : le poste d'une carte, ou
  // le defaut recalcule (jamais un poste reste coche d'une ouverture precedente).
  const openInvite = (poste?: StaffPoste) => {
    const postes = poste ? [poste] : defaultPostes;
    data.setInvitePostes(postes);
    link.setPostes(postes);
    data.setIsModalOpen(true);
  };

  // Seul membre : le proprietaire (ligne `owner`), sans autre membre listee.
  const onlyOwner =
    (serverListPagination ? serverListPagination.total <= 1 : true) &&
    data.users.every((u) => (u.postes ?? []).includes('owner'));
  const showStarterCard =
    data.canManageUsers && onlyOwner && (soloTeam || suggestedGrantable.length > 0);

  // Edit user state
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPostes, setEditPostes] = useState<StaffPoste[]>([]);
  const [editSaving, setEditSaving] = useState(false);
  const [sendingResetLink, setSendingResetLink] = useState(false);

  const openEditModal = (user: AdminUser) => {
    setEditingUser(user);
    setEditName(user.full_name || '');
    setEditEmail(user.email);
    // Le proprietaire n'est jamais ouvert ici (aucune action sur lui).
    setEditPostes((user.postes ?? []).filter((p): p is StaffPoste => p !== 'owner'));
  };

  // Le champ "nouveau mot de passe" a disparu: le serveur n'ecrit plus le mot
  // de passe d'autrui (constat ACT-14), il envoie un lien de reinitialisation
  // au titulaire. Garder un champ dont la valeur etait ignoree affichait
  // "utilisateur mis a jour" alors que rien ne changeait: le patron croyait
  // avoir donne un mot de passe a son equipier. L'action est donc explicite,
  // et son message dit a quelle adresse le lien est parti.
  const handleSendResetLink = async () => {
    if (!editingUser) return;
    setSendingResetLink(true);
    try {
      const res = await actionResetUserPassword(tenantId, editingUser.id);
      if (res.error) {
        toast({ title: res.error, variant: 'destructive' });
        return;
      }
      // Le toast ne NOMME plus d'adresse (reserve S3' du contre-audit LOT 4).
      // Il affichait `editingUser.email`, c'est-a-dire le miroir
      // `admin_users.email`, alors que le serveur envoie le lien a l'adresse
      // portee par le COMPTE AUTH de la cible (admin.ts, getUserById). Les deux
      // divergent des qu'un changement d'adresse n'a pas ete confirme par le
      // titulaire: le message affirmait alors un destinataire que le serveur
      // n'avait pas utilise - le meme mensonge d'interface que ce lot pretend
      // avoir ferme. Retourner l'adresse reellement utilisee aurait divulgue a
      // l'appelant l'adresse privee du compte auth; on n'en nomme donc aucune.
      toast({ title: t('resetLinkSent') });
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
    } finally {
      setSendingResetLink(false);
    }
  };

  // Per-user permission override dialog
  const [permsUser, setPermsUser] = useState<AdminUser | null>(null);

  const handleEditSave = async () => {
    if (!editingUser) return;
    setEditSaving(true);
    try {
      // Update name/postes if changed. Les postes ne partent que s'ils ont
      // change: les renvoyer a l'identique ferait rejouer la regle "on ne donne
      // pas un droit qu'on n'a pas" sur un simple changement de nom.
      const postesChanged = editPostes.join() !== (editingUser.postes ?? []).join();
      if (editName !== editingUser.full_name || postesChanged) {
        const res = await actionUpdateAdminUser(tenantId, editingUser.id, {
          full_name: editName,
          ...(postesChanged ? { postes: editPostes } : {}),
          is_active: editingUser.is_active,
        });
        if (res.error) {
          toast({ title: res.error, variant: 'destructive' });
          return;
        }
      }
      // Update email if changed: la nouvelle adresse doit d'abord confirmer (A-09).
      let emailChangeRequested = false;
      if (editEmail !== editingUser.email) {
        const res = await actionUpdateUserEmail(tenantId, editingUser.id, editEmail);
        if (res.error) {
          toast({ title: res.error, variant: 'destructive' });
          return;
        }
        emailChangeRequested = true;
      }
      toast({ title: emailChangeRequested ? t('emailChangeSent') : t('userUpdated') });
      setEditingUser(null);
      window.location.reload();
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <RoleGuard permission="team.view">
      <div className="h-full flex flex-col overflow-hidden">
        <div className="shrink-0 space-y-4">
          <AdminPageHeader
            title={t('title')}
            actions={
              data.canManageUsers ? (
                <Button size="sm" onClick={() => openInvite()} className="shrink-0">
                  <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={1.5} size={16} />
                  {t('newMember')}
                </Button>
              ) : undefined
            }
          />
          {data.planLimitMessage && (
            <PlanLimitBanner
              message={data.planLimitMessage}
              ctaLabel={t('limitBannerCta')}
              href={`${pathname.replace(/\/users\/?$/, '')}/subscription`}
            />
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4 sm:mt-6 space-y-6">
          {showStarterCard && (
            <TeamStarterCard
              solo={soloTeam}
              postes={suggestedGrantable}
              onInvite={(poste) => openInvite(poste)}
            />
          )}

          <UsersTable
            users={data.users}
            actor={{ id: currentAdminUserId, isOwner, levels }}
            posteOverrides={posteOverrides}
            canManageUsers={data.canManageUsers}
            onToggleStatus={data.handleToggleStatus}
            onDeleteUser={data.handleDeleteUser}
            onEditUser={data.canManageUsers ? openEditModal : undefined}
            onEditPermissions={data.canEditPermissions ? setPermsUser : undefined}
            onClearCode={isOwner ? handleClearCode : undefined}
          />

          {useServerPagination && serverListPagination && (
            <ListPagination
              page={listPage}
              pageSize={serverListPagination.pageSize}
              totalCount={serverListPagination.total}
              onPageChange={handlePageChange}
            />
          )}

          {/* Pending Invitations Section */}
          {data.canManageUsers && (
            <PendingInvitations
              actor={{ isOwner, levels }}
              posteOverrides={posteOverrides}
              pendingOnly={data.pendingOnly}
              loadingInvitations={data.loadingInvitations}
              resendingId={data.resendingId}
              cancellingId={data.cancellingId}
              onResend={data.handleResendInvitation}
              onCancel={data.handleCancelInvitation}
              link={link}
            />
          )}
        </div>

        {/* Add Member Modal */}
        <AdminModal
          isOpen={data.isModalOpen}
          onClose={() => data.setIsModalOpen(false)}
          title={t('addMember')}
        >
          <UserForm
            inviteEmail={data.inviteEmail}
            setInviteEmail={data.setInviteEmail}
            invitePostes={data.invitePostes}
            setInvitePostes={data.setInvitePostes}
            grantablePostes={grantablePostes}
            suggestedPostes={suggestedGrantable}
            inviting={data.inviting}
            onSendInvitation={data.handleSendInvitation}
            link={link}
            onClose={() => data.setIsModalOpen(false)}
          />
        </AdminModal>

        <LinkInviteResult link={link} />

        {/* Edit User Modal */}
        <AdminModal
          isOpen={!!editingUser}
          onClose={() => setEditingUser(null)}
          title={t('editUser')}
          description={editingUser?.full_name || editingUser?.email}
        >
          <FieldGroup>
            <Row label={t('fullName')} htmlFor="edit-user-name">
              <Input
                id="edit-user-name"
                autoComplete="off"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </Row>
            <Row label={t('email')} htmlFor="edit-user-email">
              <Input
                id="edit-user-email"
                type="email"
                autoComplete="off"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
            </Row>
            <Field>
              <FieldLabel id="edit-postes-label">{t('postesLabel')}</FieldLabel>
              <FieldDescription>{t('postesHint')}</FieldDescription>
              <PostesPicker
                idPrefix="edit-poste"
                labelledBy="edit-postes-label"
                value={editPostes}
                onChange={setEditPostes}
                grantable={grantablePostes}
              />
            </Field>
            <Field orientation="responsive">
              <FieldContent>
                <FieldLabel>{t('passwordSection')}</FieldLabel>
                <FieldDescription>{t('resetLinkHint')}</FieldDescription>
              </FieldContent>
              <Button
                variant="outline"
                disabled={sendingResetLink}
                onClick={handleSendResetLink}
                size="sm"
              >
                {sendingResetLink && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    strokeWidth={1.5}
                    size={16}
                    className="animate-spin motion-reduce:animate-none"
                  />
                )}
                {t('sendResetLink')}
              </Button>
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-6 gap-2 sm:gap-0">
            <Button variant="ghost" size="sm" onClick={() => setEditingUser(null)}>
              {tc('cancel')}
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={editSaving || editPostes.length === 0}
              onClick={handleEditSave}
            >
              {editSaving && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                />
              )}
              {tc('saveChanges')}
            </Button>
          </DialogFooter>
        </AdminModal>
        {/* Per-user permission override dialog (remounts per user via key) */}
        {permsUser && (
          <UserPermissionsDialog
            key={permsUser.id}
            user={permsUser}
            tenantId={tenantId}
            posteOverrides={posteOverrides}
            onClose={() => setPermsUser(null)}
            onSaved={() => {
              setPermsUser(null);
              window.location.reload();
            }}
          />
        )}
        {ConfirmDialog}
      </div>
    </RoleGuard>
  );
}

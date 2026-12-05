'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, Mail01Icon, SentIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PostesPicker from '@/components/features/users/PostesPicker';
import LinkInviteForm from '@/components/features/users/LinkInviteForm';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import type { StaffPoste } from '@/types/permission.types';
import type { LinkInvitationState } from '@/hooks/useLinkInvitation';

interface UserFormProps {
  // Invitation form
  inviteEmail: string;
  setInviteEmail: (email: string) => void;
  invitePostes: StaffPoste[];
  setInvitePostes: (postes: StaffPoste[]) => void;
  /** Postes que l'acteur peut donner (voir PostesPicker). */
  grantablePostes: readonly StaffPoste[];
  /** Postes de depart proposes en premier (type et taille de l'etablissement). */
  suggestedPostes: readonly StaffPoste[];
  inviting: boolean;
  onSendInvitation: () => Promise<void>;

  /** Onglet "Par WhatsApp" (lot 4) : prenom, postes, creation du lien. */
  link: Pick<
    LinkInvitationState,
    'firstName' | 'setFirstName' | 'postes' | 'setPostes' | 'creating' | 'handleCreate'
  >;

  onClose: () => void;
}

// --- Component ---------------------------------------------

export default function UserForm({
  inviteEmail,
  setInviteEmail,
  invitePostes,
  setInvitePostes,
  grantablePostes,
  suggestedPostes,
  inviting,
  onSendInvitation,
  link,
  onClose,
}: UserFormProps) {
  const t = useTranslations('users');
  const seg = useSegmentTerms();

  return (
    // Lot 4 : deux canaux. WhatsApp par defaut (l'employe n'a pas toujours
    // d'adresse e-mail a donner) ; l'e-mail reste le formulaire d'avant.
    <Tabs defaultValue="lien" className="space-y-4">
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="lien" className="min-h-[40px]">
          {t('inviteTabWhatsApp')}
        </TabsTrigger>
        <TabsTrigger value="email" className="min-h-[40px]">
          {t('inviteTabEmail')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="lien">
        <LinkInviteForm
          firstName={link.firstName}
          setFirstName={link.setFirstName}
          postes={link.postes}
          setPostes={link.setPostes}
          grantablePostes={grantablePostes}
          suggestedPostes={suggestedPostes}
          creating={link.creating}
          onCreate={link.handleCreate}
          onClose={onClose}
        />
      </TabsContent>
      <TabsContent value="email">
        <div className="space-y-4">
          {/* Seul chemin pour faire entrer du personnel: l'invitation (le titulaire du compte choisit son mot de passe). */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">{t('memberEmail')}</Label>
              <div className="relative">
                <HugeiconsIcon
                  icon={Mail01Icon}
                  strokeWidth={1.5}
                  size={16}
                  className="absolute left-3 top-3 text-app-text-muted"
                />
                <Input
                  id="invite-email"
                  className="pl-9"
                  type="email"
                  placeholder={seg.emailPlaceholder}
                  autoComplete="off"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label id="invite-postes-label">{t('postesLabel')}</Label>
              <p className="text-xs text-app-text-secondary">{t('postesHint')}</p>
              <PostesPicker
                idPrefix="invite-poste"
                labelledBy="invite-postes-label"
                value={invitePostes}
                onChange={setInvitePostes}
                grantable={grantablePostes}
                suggested={suggestedPostes}
              />
            </div>

            <div className="pt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t('cancel')}
              </Button>
              <Button
                size="sm"
                onClick={onSendInvitation}
                disabled={inviting || invitePostes.length === 0}
              >
                {inviting ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    strokeWidth={1.5}
                    size={16}
                    className="animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <HugeiconsIcon icon={SentIcon} strokeWidth={1.5} size={16} />
                )}
                {t('sendInvitation')}
              </Button>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}

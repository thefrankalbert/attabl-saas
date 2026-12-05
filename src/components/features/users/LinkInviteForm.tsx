'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Link02Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PostesPicker from '@/components/features/users/PostesPicker';
import type { StaffPoste } from '@/types/permission.types';

interface LinkInviteFormProps {
  firstName: string;
  setFirstName: (value: string) => void;
  postes: StaffPoste[];
  setPostes: (postes: StaffPoste[]) => void;
  /** Postes que l'acteur peut donner (meme regle que le serveur). */
  grantablePostes: readonly StaffPoste[];
  /** Postes de depart proposes en premier (type et taille de l'etablissement). */
  suggestedPostes: readonly StaffPoste[];
  creating: boolean;
  onCreate: () => void;
  onClose: () => void;
}

/**
 * Onglet "Par WhatsApp" du dialogue d'invitation (lot 4, conception A.1) :
 * prenom facultatif (pour reconnaitre le lien), postes, "Creer le lien".
 */
export default function LinkInviteForm({
  firstName,
  setFirstName,
  postes,
  setPostes,
  grantablePostes,
  suggestedPostes,
  creating,
  onCreate,
  onClose,
}: LinkInviteFormProps) {
  const t = useTranslations('users');

  return (
    <div className="space-y-4">
      <p className="text-sm text-app-text-secondary">{t('linkIntro')}</p>
      <div className="space-y-2">
        <Label htmlFor="invite-first-name">{t('linkFirstName')}</Label>
        <Input
          id="invite-first-name"
          autoComplete="off"
          maxLength={60}
          placeholder={t('linkFirstNamePlaceholder')}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          className="min-h-[44px]"
        />
      </div>

      <div className="space-y-2">
        <Label id="link-postes-label">{t('postesLabel')}</Label>
        <p className="text-xs text-app-text-secondary">{t('postesHint')}</p>
        <PostesPicker
          idPrefix="link-poste"
          labelledBy="link-postes-label"
          value={postes}
          onChange={setPostes}
          grantable={grantablePostes}
          suggested={suggestedPostes}
        />
      </div>

      <div className="pt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button variant="default" onClick={onCreate} disabled={creating || postes.length === 0}>
          {creating ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              strokeWidth={1.5}
              size={16}
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <HugeiconsIcon icon={Link02Icon} strokeWidth={1.5} size={16} />
          )}
          {t('linkCreate')}
        </Button>
      </div>
    </div>
  );
}

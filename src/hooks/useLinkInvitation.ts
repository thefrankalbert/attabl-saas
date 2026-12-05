'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';
import type { StaffPoste } from '@/types/permission.types';

/** Lien rendu UNE fois par le serveur (la base n'en garde que l'empreinte). */
interface IssuedLink {
  url: string;
  whatsappUrl: string;
  firstName: string | null;
}

interface UseLinkInvitationParams {
  /** Recharge la liste des invitations en attente. */
  onChanged: () => void;
  /** Limite du plan : bandeau "plan superieur" de l'ecran Equipe. */
  onPlanLimit: (message: string) => void;
  /** Ferme le dialogue d'invitation (lien cree, ou limite du plan). */
  closeInviteModal: () => void;
  /** Postes coches dans une nouvelle invitation (et apres une creation). */
  defaultPostes: StaffPoste[];
}

/**
 * Invitation par lien WhatsApp depuis l'ecran Equipe (lot 4, conception A.1) :
 * creation, "Nouveau lien" sur une invitation en attente, et le lien a montrer.
 */
export function useLinkInvitation({
  onChanged,
  onPlanLimit,
  closeInviteModal,
  defaultPostes,
}: UseLinkInvitationParams) {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const { toast } = useToast();

  const [firstName, setFirstName] = useState('');
  const [postes, setPostes] = useState<StaffPoste[]>(defaultPostes);
  const [creating, setCreating] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedLink | null>(null);

  async function readFailure(response: Response): Promise<string> {
    const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
    // Plafond quotidien partage avec les e-mails : message dedie (constat F8).
    if (response.status === 429) {
      return data.code === 'DAILY_LIMIT' ? t('linkDailyLimit') : t('linkRateLimited');
    }
    if (data.code === 'PLAN_LIMIT' && data.error) {
      onPlanLimit(data.error);
      closeInviteModal();
      return '';
    }
    return data.error || tc('unknownError');
  }

  async function handleCreate(): Promise<boolean> {
    if (postes.length === 0) {
      toast({ title: t('posteRequired'), variant: 'destructive' });
      return false;
    }
    setCreating(true);
    try {
      const response = await fetch('/api/invitations/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postes, first_name: firstName }),
      });
      if (!response.ok) {
        const message = await readFailure(response);
        if (message) toast({ title: tc('error'), description: message, variant: 'destructive' });
        return false;
      }
      const data = (await response.json()) as { url: string; whatsappUrl: string };
      setIssued({ url: data.url, whatsappUrl: data.whatsappUrl, firstName: firstName || null });
      setFirstName('');
      setPostes(defaultPostes);
      closeInviteModal();
      onChanged();
      return true;
    } catch {
      toast({ title: tc('error'), description: tc('unknownError'), variant: 'destructive' });
      return false;
    } finally {
      setCreating(false);
    }
  }

  /** "Nouveau lien" : nouveau jeton, l'ancien lien ne marche plus. */
  async function handleRegenerate(invitationId: string, invitedFirstName: string | null) {
    setRegeneratingId(invitationId);
    try {
      const response = await fetch(`/api/invitations/${invitationId}/resend`, { method: 'POST' });
      if (!response.ok) {
        const message = await readFailure(response);
        if (message) toast({ title: tc('error'), description: message, variant: 'destructive' });
        return;
      }
      const data = (await response.json()) as { url: string; whatsappUrl: string };
      setIssued({ url: data.url, whatsappUrl: data.whatsappUrl, firstName: invitedFirstName });
      onChanged();
    } catch {
      toast({ title: tc('error'), description: tc('unknownError'), variant: 'destructive' });
    } finally {
      setRegeneratingId(null);
    }
  }

  async function copyIssuedLink() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.url);
      toast({ title: t('linkCopied') });
    } catch {
      toast({ title: t('linkCopyFailed'), variant: 'destructive' });
    }
  }

  return {
    firstName,
    setFirstName,
    postes,
    setPostes,
    creating,
    regeneratingId,
    issued,
    clearIssued: () => setIssued(null),
    handleCreate,
    handleRegenerate,
    copyIssuedLink,
  };
}

export type LinkInvitationState = ReturnType<typeof useLinkInvitation>;

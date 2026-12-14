'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Copy01Icon, WhatsappIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import AdminModal from '@/components/admin/AdminModal';
import { DialogFooter } from '@/components/ui/dialog';
import type { LinkInvitationState } from '@/hooks/useLinkInvitation';

interface LinkInviteResultProps {
  link: Pick<LinkInvitationState, 'issued' | 'copyIssuedLink' | 'clearIssued'>;
}

/**
 * Le lien vient d'etre cree (ou regenere) : il ne se reaffichera plus, la base
 * n'en garde que l'empreinte. "Envoyer sur WhatsApp" ouvre le choix du contact
 * avec le texte pre-rempli ; "Copier le lien" pour tout autre canal.
 */
export default function LinkInviteResult({ link }: LinkInviteResultProps) {
  const t = useTranslations('users');
  const { issued } = link;

  return (
    <AdminModal
      isOpen={!!issued}
      onClose={link.clearIssued}
      title={t('linkResultTitle')}
      description={
        issued
          ? issued.firstName
            ? t('linkReadyFor', { name: issued.firstName })
            : t('linkReady')
          : undefined
      }
    >
      {issued && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="min-h-[44px] flex-1 gap-2">
              <a href={issued.whatsappUrl} target="_blank" rel="noopener noreferrer">
                <HugeiconsIcon icon={WhatsappIcon} strokeWidth={1.5} size={16} />
                {t('linkSendWhatsApp')}
              </a>
            </Button>
            <Button
              variant="outline"
              className="min-h-[44px] flex-1 gap-2"
              onClick={link.copyIssuedLink}
            >
              <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} size={16} />
              {t('linkCopy')}
            </Button>
          </div>
          <Alert>
            <AlertDescription className="text-sm">{t('linkWarning')}</AlertDescription>
          </Alert>
          <DialogFooter>
            <Button variant="ghost" onClick={link.clearIssued}>
              {t('linkDone')}
            </Button>
          </DialogFooter>
        </div>
      )}
    </AdminModal>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import { WhatsappIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { WHATSAPP_LINK } from '@/components/marketing/home/whatsapp';

/** Aide WhatsApp dans la barre du haut, a cote des notifications. */
export function SupportWhatsappButton() {
  const t = useTranslations('admin.firstStepsChecklist');
  return (
    // Meme taille que les autres icones de la barre. `data-aide` fait ceder la
    // pastille du restaurant sur telephone, pour que son nom garde sa place.
    <Button asChild variant="ghost" size="icon" className="h-7 w-7 rounded-[0.625rem] max-sm:-mr-1">
      <a
        data-aide=""
        href={WHATSAPP_LINK}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('help')}
        title={t('help')}
      >
        <HugeiconsIcon icon={WhatsappIcon} size={16} strokeWidth={1.5} aria-hidden />
      </a>
    </Button>
  );
}

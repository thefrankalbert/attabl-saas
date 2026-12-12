'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CustomerSupportIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import type { SupportContact } from '@/lib/support-contact';

const SUPPORT_EMAIL = 'support@attabl.com';

interface SupportContactCardProps {
  /** Le numero regle en console plateforme, sinon le numero officiel d'ATTABL. */
  contact: SupportContact;
  whatsappHref: string;
  phoneHref: string;
}

/**
 * L'aide humaine, en premier. WhatsApp ne s'ouvre que si l'application est
 * installee (souvent pas sur une tablette de caisse): le numero reste donc
 * visible et copiable, et l'e-mail est toujours propose.
 */
export function SupportContactCard({ contact, whatsappHref, phoneHref }: SupportContactCardProps) {
  const t = useTranslations('adminSupport');

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(contact.display);
      toast.success(t('numberCopied'));
    } catch {
      toast.error(t('copyFailed', { phone: contact.display }));
    }
  };

  return (
    <SectionCard icon={CustomerSupportIcon} title={t('contactTitle')} headingLevel="h2">
      <p className="text-sm text-app-text-secondary">
        {t('contactBodyPhone', { phone: contact.display })}
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button asChild size="sm">
          <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
            {t('whatsappCta')}
          </a>
        </Button>
        <Button variant="outline" size="sm" onClick={copyNumber}>
          {t('copyNumber')}
        </Button>
        <Button asChild variant="outline" size="sm" className="sm:hidden">
          <a href={phoneHref}>{t('callCta')}</a>
        </Button>
        <Button asChild size="sm" variant="ghost">
          <a href={`mailto:${SUPPORT_EMAIL}`}>{t('emailCta')}</a>
        </Button>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-app-text-muted">{t('noWhatsappHint')}</p>
    </SectionCard>
  );
}

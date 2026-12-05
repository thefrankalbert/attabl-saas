'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CustomerSupportIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import type { SupportContact } from '@/lib/support-contact';

const SUPPORT_EMAIL = 'support@attabl.com';

interface SupportContactCardProps {
  /** null tant qu'aucun numero n'est enregistre dans la console plateforme. */
  contact: SupportContact | null;
  whatsappHref: string | null;
  phoneHref: string | null;
}

/**
 * L'aide humaine, en premier. WhatsApp ne s'ouvre que si l'application est
 * installee (souvent pas sur une tablette de caisse): le numero reste donc
 * visible et copiable, et l'e-mail est toujours propose.
 */
export function SupportContactCard({ contact, whatsappHref, phoneHref }: SupportContactCardProps) {
  const t = useTranslations('adminSupport');

  const copyNumber = async () => {
    if (!contact) return;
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
        {contact ? t('contactBodyPhone', { phone: contact.display }) : t('contactBodyEmail')}
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {whatsappHref && (
          <Button asChild size="sm">
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
              {t('whatsappCta')}
            </a>
          </Button>
        )}
        {contact && (
          <Button variant="outline" size="sm" onClick={copyNumber}>
            {t('copyNumber')}
          </Button>
        )}
        {phoneHref && (
          <Button asChild variant="outline" size="sm" className="sm:hidden">
            <a href={phoneHref}>{t('callCta')}</a>
          </Button>
        )}
        <Button asChild size="sm" variant={contact ? 'ghost' : 'default'}>
          <a href={`mailto:${SUPPORT_EMAIL}`}>{t('emailCta')}</a>
        </Button>
      </div>

      {contact && (
        <p className="mt-4 text-xs leading-relaxed text-app-text-muted">{t('noWhatsappHint')}</p>
      )}
    </SectionCard>
  );
}

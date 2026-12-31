'use client';

import { useTranslations } from 'next-intl';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { buildActivationWhatsAppUrl } from '@/lib/invite-whatsapp';

export interface ActivationLinkOutcome {
  restaurantName: string;
  ownerName?: string | null;
  emailDelivered: boolean;
  activationUrl: string | null;
  /** Creation: restaurant gele (essai deja consomme par cette adresse). */
  frozen?: boolean;
  /** Creation: faux si pays, devise et ville ne sont pas pre-remplis dans l'onboarding. */
  prefillSaved?: boolean;
  /** Creation: faux si le journal manque (renvoi impossible depuis la console). */
  auditSaved?: boolean;
  /** Renvoi: compte deja active, un lien de mot de passe oublie est parti. */
  recovery?: boolean;
}

/**
 * Resultat d'une creation de client ou d'un renvoi de lien: e-mail parti ou
 * non, et bouton WhatsApp (decision D5). Le lien vaut une cle d'entree: il
 * n'est jamais affiche en clair, seulement confie a WhatsApp.
 */
export function ActivationLinkPanel({ outcome }: { outcome: ActivationLinkOutcome }) {
  const t = useTranslations('admin.platform.createClient');

  return (
    <div className="flex flex-col gap-3">
      <Alert
        variant={outcome.emailDelivered ? 'default' : 'destructive'}
        className={outcome.emailDelivered ? 'border-app-border' : undefined}
      >
        <AlertDescription className="text-sm">
          {outcome.recovery
            ? outcome.emailDelivered
              ? t('recoverySent')
              : t('recoveryNotSent')
            : outcome.emailDelivered
              ? t('emailSent')
              : t('emailNotSent')}
        </AlertDescription>
      </Alert>
      {outcome.frozen && (
        <Alert variant="destructive">
          <AlertDescription className="text-sm">{t('frozenNotice')}</AlertDescription>
        </Alert>
      )}
      {outcome.auditSaved === false && (
        <Alert variant="destructive">
          <AlertDescription className="text-sm">{t('auditNotSaved')}</AlertDescription>
        </Alert>
      )}
      {outcome.prefillSaved === false && (
        <Alert variant="destructive">
          <AlertDescription className="text-sm">{t('prefillNotSaved')}</AlertDescription>
        </Alert>
      )}
      {outcome.activationUrl && (
        <div className="flex flex-col gap-2 rounded-lg border border-app-border p-3">
          <p className="text-sm font-medium text-app-text">{t('ownerOnlyWarning')}</p>
          <Button asChild variant="outline" className="min-h-[44px] w-full sm:w-fit">
            <a
              href={buildActivationWhatsAppUrl(
                outcome.activationUrl,
                outcome.restaurantName,
                outcome.ownerName,
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('sendWhatsApp')}
            </a>
          </Button>
        </div>
      )}
    </div>
  );
}

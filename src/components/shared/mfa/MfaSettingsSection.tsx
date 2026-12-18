'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { SecurityCheckIcon } from '@hugeicons/core-free-icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field';
import { actionDisableMfa, actionGetMfaStatus } from '@/app/actions/mfa';
import { MfaCodeForm } from './MfaCodeForm';
import { MfaEnrollPanel } from './MfaEnrollPanel';

const STATUS_KEY = ['mfa-status'] as const;

/**
 * Volet "Double authentification" des reglages du compte: etat, activation
 * (QR code + premier code), desactivation (un code valide est exige).
 * Optionnelle pour les restaurateurs; obligatoire seulement pour le super
 * administrateur, qui y est conduit par la console elle-meme.
 */
export function MfaSettingsSection() {
  const t = useTranslations('mfa');
  const queryClient = useQueryClient();
  const [disableOpen, setDisableOpen] = useState(false);

  const status = useQuery({
    queryKey: STATUS_KEY,
    queryFn: async () => {
      const result = await actionGetMfaStatus();
      if (!result.success) throw new Error(result.error);
      return result.enabled;
    },
    staleTime: 60_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: STATUS_KEY });

  const disable = async (code: string): Promise<string | null> => {
    const result = await actionDisableMfa({ code });
    if (!result.success) return t(`errors.${result.error}`);
    setDisableOpen(false);
    toast.success(t('disabledToast'));
    await refresh();
    return null;
  };

  return (
    <FieldGroup className="gap-5">
      <FieldSeparator />
      <FieldSet className="gap-3">
        <FieldLegend variant="label" className="flex items-center gap-1.5">
          <HugeiconsIcon icon={SecurityCheckIcon} size={16} strokeWidth={1.5} />
          {t('settingsTitle')}
        </FieldLegend>
        <FieldDescription>{t('settingsSub')}</FieldDescription>

        {status.isPending ? (
          <FieldDescription>{t('loading')}</FieldDescription>
        ) : status.isError ? (
          <p role="alert" className="text-sm text-status-error">
            {t('errors.failed')}
          </p>
        ) : status.data ? (
          <Field orientation="responsive">
            <FieldContent className="flex-1">
              <FieldTitle className="text-status-success">{t('statusOn')}</FieldTitle>
            </FieldContent>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDisableOpen(true)}
              className="min-h-[44px]"
            >
              {t('disable')}
            </Button>
          </Field>
        ) : (
          <div className="space-y-3">
            <FieldDescription>{t('statusOff')}</FieldDescription>
            <MfaEnrollPanel
              startLabel={t('enable')}
              onEnrolled={() => {
                // Le serveur vient de verifier le code: le facteur est actif. On
                // l'affiche tout de suite, la relecture confirme ensuite (sur un
                // reseau lent, l'ancien etat "pas encore activee" restait visible).
                queryClient.setQueryData(STATUS_KEY, true);
                void refresh();
              }}
              onCancel={() => undefined}
              textClassName="text-[var(--muted-foreground)]"
            />
          </div>
        )}
      </FieldSet>

      <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('disableTitle')}</DialogTitle>
            <DialogDescription>{t('disableSub')}</DialogDescription>
          </DialogHeader>
          <MfaCodeForm
            onSubmitCode={disable}
            submitLabel={t('confirmDisable')}
            autoFocus
            secondary={
              <Button
                type="button"
                variant="outline"
                onClick={() => setDisableOpen(false)}
                className="min-h-[44px]"
              >
                {t('cancel')}
              </Button>
            }
          />
        </DialogContent>
      </Dialog>
    </FieldGroup>
  );
}

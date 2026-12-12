'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { actionSubmitBetaFeedback } from '@/app/actions/beta-feedback';
import type { BetaFeedbackFormValues } from '@/lib/validations/beta-feedback.schema';

/** Envoi commun aux deux formulaires : etat d'envoi, message d'erreur et toast. */
export function useBetaSubmit() {
  const t = useTranslations('betaFeedback');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  /** Renvoie `true` quand le retour est bien parti. */
  async function submit(values: BetaFeedbackFormValues, siteWeb: string): Promise<boolean> {
    setSending(true);
    setFormError(null);
    try {
      // Code d'acces du lien partage aux testeurs (?code=...), lu au moment de l'envoi.
      const code = new URLSearchParams(window.location.search).get('code') ?? '';
      const res = await actionSubmitBetaFeedback(values, siteWeb, code);
      if (res.success) return true;
      const message = t(`errors.${res.error}`);
      setFormError(message);
      toast.error(message);
      return false;
    } catch {
      const message = t('errors.network');
      setFormError(message);
      toast.error(message);
      return false;
    } finally {
      setSending(false);
    }
  }

  return { sending, formError, submit };
}

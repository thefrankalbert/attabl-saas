'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { actionSubmitBetaFeedback } from '@/app/actions/beta-feedback';
import type { BetaFeedbackFormValues } from '@/lib/validations/beta-feedback.schema';

// Code d'acces du lien des testeurs, garde en memoire seulement (rien sur l'appareil) :
// les deux formulaires le partagent. Apres un rechargement, il faut rouvrir le lien.
let codeRetenu = '';

/** Separe le code du reste de l'adresse ; `null` quand l'adresse n'en porte pas. */
export function extraireCode(href: string): { code: string; adresse: string } | null {
  const url = new URL(href);
  const code = url.searchParams.get('code');
  if (code === null) return null;
  url.searchParams.delete('code');
  return { code, adresse: url.pathname + url.search + url.hash };
}

/** Envoi commun aux deux formulaires : etat d'envoi, message d'erreur et toast. */
export function useBetaSubmit() {
  const t = useTranslations('betaFeedback');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // ?code= est retire de l'adresse des la lecture : il ne part pas dans le referrer
  // (mesure d'audience, liens suivants).
  useEffect(() => {
    const lu = extraireCode(window.location.href);
    if (!lu) return;
    codeRetenu = lu.code;
    window.history.replaceState(null, '', lu.adresse);
  }, []);

  /** Renvoie `true` quand le retour est bien parti. */
  async function submit(values: BetaFeedbackFormValues, siteWeb: string): Promise<boolean> {
    setSending(true);
    setFormError(null);
    try {
      const res = await actionSubmitBetaFeedback(values, siteWeb, codeRetenu);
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

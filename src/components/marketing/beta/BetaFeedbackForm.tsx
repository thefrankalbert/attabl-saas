'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowRight, Loader2 } from 'lucide-react';
import { actionSubmitBetaFeedback } from '@/app/actions/beta-feedback';
import {
  betaFeedbackSchema,
  type BetaFeedbackFormValues,
  type BetaFeedbackInput,
} from '@/lib/validations/beta-feedback.schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form } from '@/components/ui/form';
import { BlurFade } from '@/components/ui/blur-fade';
import { BetaFeedbackFields } from './BetaFeedbackFields';
import { BetaFeedbackThanks } from './BetaFeedbackThanks';

const DEFAULTS: Partial<BetaFeedbackFormValues> = {
  prenom: '',
  ecran: '',
  description: '',
  recontact: false,
  whatsapp: '',
};

export function BetaFeedbackForm() {
  const t = useTranslations('betaFeedback');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Pot de miel : etat local, hors schema. Un humain ne le voit jamais.
  const [siteWeb, setSiteWeb] = useState('');

  const form = useForm<BetaFeedbackFormValues, unknown, BetaFeedbackInput>({
    resolver: zodResolver(betaFeedbackSchema),
    defaultValues: DEFAULTS,
  });

  async function onSubmit(values: BetaFeedbackInput) {
    setSending(true);
    setFormError(null);
    try {
      const res = await actionSubmitBetaFeedback(values, siteWeb);
      if (res.success) {
        setSent(true);
        return;
      }
      const message = t(`errors.${res.error}`);
      setFormError(message);
      toast.error(message);
    } catch {
      const message = t('errors.network');
      setFormError(message);
      toast.error(message);
    } finally {
      setSending(false);
    }
  }

  function reset() {
    form.reset(DEFAULTS);
    setSiteWeb('');
    setFormError(null);
    setSent(false);
  }

  return (
    <BlurFade offset={14} blur="0px" duration={0.6}>
      <div className="text-center">
        <span className="text-[13px] font-semibold uppercase tracking-[0.02em] text-zinc-500 dark:text-zinc-400">
          {t('eyebrow')}
        </span>
        <h1 className="mt-3 text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] text-zinc-950 sm:text-[40px] dark:text-zinc-50">
          {t('title')}
        </h1>
        <p className="mx-auto mt-4 max-w-[460px] text-[17px] leading-[1.5] text-zinc-600 dark:text-zinc-400">
          {t('subtitle')}
        </p>
      </div>

      <div className="mt-9 rounded-2xl border border-zinc-200 bg-white p-5 shadow-[0_30px_60px_-40px_rgba(9,9,11,0.18)] sm:p-8 dark:border-zinc-800 dark:bg-zinc-950">
        {sent ? (
          <BetaFeedbackThanks onAnother={reset} />
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-6">
              {/* Pot de miel : conteneur taille-0 clippe, jamais de position negative */}
              <div className="h-0 w-0 overflow-hidden opacity-0" aria-hidden="true">
                <Input
                  type="text"
                  name="siteWeb"
                  value={siteWeb}
                  onChange={(e) => setSiteWeb(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <BetaFeedbackFields />

              {formError && (
                <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                  {formError}
                </p>
              )}

              <Button
                type="submit"
                disabled={sending}
                className="h-auto min-h-[48px] w-full rounded-[10px] bg-zinc-900 px-6 py-3 text-[15px] font-semibold text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {sending ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('submitting')}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    {t('submit')}
                    <ArrowRight className="h-4 w-4" />
                  </span>
                )}
              </Button>
              <p className="text-center text-[13px] text-zinc-500 dark:text-zinc-400">
                {t('note')}
              </p>
            </form>
          </Form>
        )}
      </div>
    </BlurFade>
  );
}

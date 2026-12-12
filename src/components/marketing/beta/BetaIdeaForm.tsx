'use client';

import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Loading03Icon,
  SentIcon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import type { z } from 'zod';
import {
  IMPORTANCES,
  fonctionnaliteFormSchema,
  type FonctionnaliteFormValues,
} from '@/lib/validations/beta-feedback.schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { BetaChoiceCards } from './BetaChoiceCards';
import { BetaContactFields, FIELD_CLASS, LABEL_CLASS } from './BetaContactFields';
import { BetaHoneypot } from './BetaHoneypot';
import { TEXTAREA_CLASS } from './BetaLongText';
import { IMPORTANCE_ICONS, type BetaRecap, BETA_CARD } from './beta-config';
import { useBetaSubmit } from './use-beta-submit';

type IdeaOutput = z.output<typeof fonctionnaliteFormSchema>;

const BTN =
  'h-auto min-h-[44px] min-w-0 whitespace-normal rounded-[10px] px-5 py-2 text-[15px] font-semibold [&_svg]:size-4';
const PRIMARY = `${BTN} bg-zinc-900 text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200`;
/** Carte d'une etape : les deux sont empilees, la cachee reserve sa hauteur. */
const STEP = 'col-start-1 row-start-1 flex min-w-0 flex-col gap-3';

const DEFAULTS: Partial<FonctionnaliteFormValues> = {
  typeRetour: 'fonctionnalite',
  titre: '',
  description: '',
  prenom: '',
  recontact: false,
  whatsapp: '',
};

/** Onglet "Proposer une fonctionnalite" : l'idee, puis qui la propose. */
export function BetaIdeaForm({ onSent }: { onSent: (recap: BetaRecap) => void }) {
  const t = useTranslations('betaFeedback');
  const [siteWeb, setSiteWeb] = useState('');
  const [step, setStep] = useState<0 | 1>(0);
  const { sending, formError, submit } = useBetaSubmit();
  const form = useForm<FonctionnaliteFormValues, unknown, IdeaOutput>({
    resolver: zodResolver(fonctionnaliteFormSchema),
    defaultValues: DEFAULTS,
  });

  async function send(values: IdeaOutput) {
    if (await submit(values, siteWeb)) {
      onSent({ kind: 'fonctionnalite', prenom: values.prenom, titre: values.titre });
    }
  }

  async function next() {
    if (await form.trigger(['titre', 'description', 'importance'], { shouldFocus: true })) {
      setStep(1);
    }
  }

  // Entree dans un champ de la premiere etape : on passe a la suite, rien n'est envoye.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (step === 0) {
      e.preventDefault();
      void next();
      return;
    }
    void form.handleSubmit(send)(e);
  }

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} noValidate className={`${BETA_CARD} flex flex-col gap-3`}>
        <BetaHoneypot value={siteWeb} onChange={setSiteWeb} />

        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold leading-tight tracking-[-0.02em] text-zinc-950 sm:text-xl dark:text-zinc-50">
            {t('idea.title')}
          </h2>
          <p className="text-[13px] leading-[1.4] text-zinc-500 sm:text-sm dark:text-zinc-400">
            {t('idea.hint')}
          </p>
        </div>

        <div className="grid items-start">
          <div
            className={`${STEP} ${step === 0 ? '' : 'invisible'}`}
            aria-hidden={step !== 0}
            inert={step !== 0}
          >
            <FormField
              control={form.control}
              name="titre"
              render={({ field }) => (
                <FormItem className="space-y-1">
                  <FormLabel className={LABEL_CLASS}>{t('idea.titleLabel')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      maxLength={120}
                      placeholder={t('idea.titlePlaceholder')}
                      className={FIELD_CLASS}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem className="space-y-1">
                  <FormLabel className={LABEL_CLASS}>{t('idea.descriptionLabel')}</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      rows={3}
                      maxLength={4000}
                      placeholder={t('idea.descriptionPlaceholder')}
                      className={TEXTAREA_CLASS}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="importance"
              render={({ field }) => (
                <FormItem className="space-y-2">
                  <p id="beta-importance-label" className={LABEL_CLASS}>
                    {t('idea.importanceLabel')}
                  </p>
                  <FormControl>
                    <BetaChoiceCards
                      name="importance"
                      labelledBy="beta-importance-label"
                      value={field.value}
                      onChange={field.onChange}
                      className="grid-cols-3 max-sm:[&>label]:flex-col max-sm:[&>label]:justify-center max-sm:[&>label]:px-1 max-sm:[&>label]:text-center max-sm:[&>label>div]:hidden max-sm:[&_span]:text-xs"
                      options={IMPORTANCES.map((v) => ({
                        value: v,
                        label: t(`idea.importances.${v}`),
                        hint: t(`idea.importanceHints.${v}`),
                        icon: IMPORTANCE_ICONS[v],
                      }))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button type="button" onClick={() => void next()} className={PRIMARY}>
              {t('next')}
              <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
            </Button>
          </div>

          <div
            className={`${STEP} ${step === 1 ? '' : 'invisible'}`}
            aria-hidden={step !== 1}
            inert={step !== 1}
          >
            <BetaContactFields />

            {formError && (
              <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep(0)}
                disabled={sending}
                className={`${BTN} text-zinc-600 dark:text-zinc-400`}
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
                {t('back')}
              </Button>
              <Button type="submit" disabled={sending} className={PRIMARY}>
                <HugeiconsIcon
                  icon={sending ? Loading03Icon : SentIcon}
                  strokeWidth={1.5}
                  className={sending ? 'animate-spin' : undefined}
                />
                {sending ? t('submitting') : t('idea.submit')}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </Form>
  );
}

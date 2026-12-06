'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, SentIcon } from '@hugeicons/core-free-icons';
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

const DEFAULTS: Partial<FonctionnaliteFormValues> = {
  typeRetour: 'fonctionnalite',
  titre: '',
  description: '',
  prenom: '',
  recontact: false,
  whatsapp: '',
};

/** Onglet "Proposer une fonctionnalite" : un formulaire court sur une carte. */
export function BetaIdeaForm({ onSent }: { onSent: (recap: BetaRecap) => void }) {
  const t = useTranslations('betaFeedback');
  const [siteWeb, setSiteWeb] = useState('');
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

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(send)}
        noValidate
        className={`${BETA_CARD} flex flex-col gap-6`}
      >
        <BetaHoneypot value={siteWeb} onChange={setSiteWeb} />

        <div className="flex flex-col gap-1.5">
          <h2 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-zinc-950 sm:text-2xl dark:text-zinc-50">
            {t('idea.title')}
          </h2>
          <p className="text-[15px] leading-[1.5] text-zinc-500 dark:text-zinc-400">
            {t('idea.hint')}
          </p>
        </div>

        <FormField
          control={form.control}
          name="titre"
          render={({ field }) => (
            <FormItem className="space-y-2">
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
            <FormItem className="space-y-2">
              <FormLabel className={LABEL_CLASS}>{t('idea.descriptionLabel')}</FormLabel>
              <FormControl>
                <Textarea
                  {...field}
                  rows={5}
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
            <FormItem className="space-y-3">
              <p id="beta-importance-label" className={LABEL_CLASS}>
                {t('idea.importanceLabel')}
              </p>
              <FormControl>
                <BetaChoiceCards
                  name="importance"
                  labelledBy="beta-importance-label"
                  value={field.value}
                  onChange={field.onChange}
                  className="grid-cols-1 sm:grid-cols-3"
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

        <BetaContactFields />

        {formError && (
          <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}

        <Button
          type="submit"
          disabled={sending}
          className="h-auto min-h-[48px] w-full rounded-[10px] bg-zinc-900 px-6 py-3 text-[15px] font-semibold text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200 [&_svg]:size-4"
        >
          <HugeiconsIcon
            icon={sending ? Loading03Icon : SentIcon}
            strokeWidth={1.5}
            className={sending ? 'animate-spin' : undefined}
          />
          {sending ? t('submitting') : t('idea.submit')}
        </Button>
      </form>
    </Form>
  );
}

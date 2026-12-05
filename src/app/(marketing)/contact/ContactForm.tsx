'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowRight01Icon,
  Loading03Icon,
  Tick02Icon,
  WhatsappIcon,
} from '@hugeicons/core-free-icons';
import { actionSubmitContactForm, type ContactState } from '@/app/actions/contact';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { WHATSAPP_LINK } from '@/components/marketing/home/whatsapp';
import { CTA_PRIMARY, MUTED } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const SAISIE = ['name', 'company', 'email', 'message'] as const;

// Etat du formulaire + saisie rendue par l'action. React 19 vide le formulaire
// apres chaque action: les champs se reremplissent depuis `values`, pour qu'une
// erreur (validation ou reseau coupe) ne fasse pas perdre le message du visiteur.
type ContactFormState = ContactState & {
  values?: Partial<Record<(typeof SAISIE)[number], string>>;
};

function readValues(formData: FormData): NonNullable<ContactFormState['values']> {
  const values: NonNullable<ContactFormState['values']> = {};
  for (const key of SAISIE) {
    const v = formData.get(key);
    values[key] = typeof v === 'string' ? v : '';
  }
  return values;
}

const FIELD =
  'h-11 rounded-lg border-trait bg-transparent text-base text-encre focus-visible:border-encre/50 focus-visible:ring-0 dark:text-white dark:focus-visible:border-white/50';
const LABEL = 'text-[13px] font-medium text-encre/70 dark:text-white/70';

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useTranslations('contact');
  return (
    <Button
      type="submit"
      disabled={pending}
      className={cn(CTA_PRIMARY, 'h-11 self-start hover:bg-black dark:hover:bg-white/90')}
    >
      {pending ? (
        <span className="flex items-center gap-2">
          <HugeiconsIcon
            icon={Loading03Icon}
            size={16}
            strokeWidth={1.5}
            className="animate-spin"
            aria-hidden="true"
          />
          {t('submitting')}
        </span>
      ) : (
        <span className="flex items-center gap-2">
          {t('submitButton')}
          <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
      )}
    </Button>
  );
}

export function ContactForm() {
  const t = useTranslations('contact');
  // Un echec reseau fait lever l'appel de l'action: sans ce try/catch la page
  // entiere est remplacee par l'ecran d'erreur et la saisie est perdue.
  const submit = async (prev: ContactFormState, formData: FormData): Promise<ContactFormState> => {
    const values = readValues(formData);
    try {
      return { ...(await actionSubmitContactForm(prev, formData)), values };
    } catch {
      return { success: false, message: t('networkError'), values };
    }
  };
  const [formState, formAction] = useActionState<ContactFormState, FormData>(submit, {
    success: false,
    message: '',
  });

  return (
    <div className="min-w-0">
      <h2 className="font-titre text-[28px] leading-[1.1] tracking-[-0.01em] text-encre sm:text-[34px] dark:text-white">
        {t('formTitle')}
      </h2>
      <p className={cn('mt-2 text-[15px] leading-[1.5]', MUTED)}>{t('formSubtitle')}</p>

      {formState.success ? (
        <div className="mt-8 border-y border-trait py-8">
          <div className="flex size-11 items-center justify-center rounded-full border border-trait text-service">
            <HugeiconsIcon icon={Tick02Icon} size={22} strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h3 className="mt-5 font-titre text-[26px] leading-[1.1] text-encre dark:text-white">
            {t('successTitle')}
          </h3>
          <p className={cn('mt-2 max-w-[44ch] text-[15px] leading-[1.55]', MUTED)}>
            {formState.message}
          </p>
          <a
            href={WHATSAPP_LINK}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(CTA_PRIMARY, 'mt-6 gap-2')}
          >
            <HugeiconsIcon icon={WhatsappIcon} size={18} strokeWidth={1.5} aria-hidden="true" />
            {t('chWhatsappCta')}
          </a>
        </div>
      ) : (
        <form action={formAction} className="mt-6 flex flex-col gap-4">
          {/* Honeypot: zero-size clipped (never -left-[9999px] inside a scroll container) */}
          <div className="h-0 w-0 overflow-hidden opacity-0" aria-hidden="true">
            {/* eslint-disable-next-line react/forbid-elements -- honeypot: native input to stay invisible to bots */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="name" className={LABEL}>
                {t('labelName')}
              </Label>
              <Input
                type="text"
                name="name"
                id="name"
                required
                defaultValue={formState.values?.name}
                placeholder={t('placeholderName')}
                className={FIELD}
              />
              {formState.errors?.name && (
                <p className="text-xs text-red-600 dark:text-red-400">{formState.errors.name[0]}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="company" className={LABEL}>
                {t('labelCompany')}
              </Label>
              <Input
                type="text"
                name="company"
                id="company"
                defaultValue={formState.values?.company}
                placeholder={t('placeholderCompany')}
                className={FIELD}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email" className={LABEL}>
              {t('labelEmail')}
            </Label>
            <Input
              type="email"
              name="email"
              id="email"
              required
              defaultValue={formState.values?.email}
              placeholder={t('placeholderEmail')}
              className={FIELD}
            />
            {formState.errors?.email && (
              <p className="text-xs text-red-600 dark:text-red-400">{formState.errors.email[0]}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="message" className={LABEL}>
              {t('labelMessage')}
            </Label>
            <Textarea
              name="message"
              id="message"
              rows={4}
              required
              defaultValue={formState.values?.message}
              placeholder={t('placeholderMessage')}
              className="min-h-[110px] resize-y rounded-lg border-trait bg-transparent text-base text-encre focus-visible:border-encre/50 focus-visible:ring-0 dark:text-white dark:focus-visible:border-white/50"
            />
            {formState.errors?.message && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {formState.errors.message[0]}
              </p>
            )}
          </div>
          {formState.message && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {formState.message}
            </p>
          )}
          <SubmitButton />
          <p className="text-[13px] text-encre/60 dark:text-white/60">{t('formNote')}</p>
        </form>
      )}
    </div>
  );
}

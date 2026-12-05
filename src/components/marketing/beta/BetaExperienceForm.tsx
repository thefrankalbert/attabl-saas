'use client';

import { useCallback, useRef, useState, type FormEvent } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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
  experienceFormSchema,
  type ExperienceFormValues,
} from '@/lib/validations/beta-feedback.schema';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Progress } from '@/components/ui/progress';
import { BetaHoneypot } from './BetaHoneypot';
import { ExperienceStepBody, STEP_TITLE_ID } from './BetaExperienceSteps';
import { EXPERIENCE_STEPS, canContinue, firstStepWithError, type BetaRecap } from './beta-config';
import { useBetaSubmit } from './use-beta-submit';

const LAST = EXPERIENCE_STEPS.length - 1;

const DEFAULTS: Partial<ExperienceFormValues> = {
  typeRetour: 'experience',
  fonctionsTestees: [],
  ceQuiPlait: '',
  ceQuiCoince: '',
  ecran: '',
  prenom: '',
  recontact: false,
  whatsapp: '',
};

const BTN = 'h-auto min-h-[48px] rounded-[10px] px-6 py-3 text-[15px] font-semibold [&_svg]:size-4';

/** Parcours "Mon experience" : une question par ecran, progression en haut. */
export function BetaExperienceForm({ onSent }: { onSent: (recap: BetaRecap) => void }) {
  const t = useTranslations('betaFeedback');
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  // Pot de miel : etat local, hors schema.
  const [siteWeb, setSiteWeb] = useState('');
  // Faux tant que la personne n'a pas change d'etape : le focus ne bouge pas a l'ouverture.
  const navigated = useRef(false);
  const { sending, formError, submit } = useBetaSubmit();

  const form = useForm<ExperienceFormValues, unknown, z.output<typeof experienceFormSchema>>({
    resolver: zodResolver(experienceFormSchema),
    defaultValues: DEFAULTS,
  });
  const key = EXPERIENCE_STEPS[step];
  const ok = canContinue(key, form.watch());

  // Le titre de la NOUVELLE etape prend le focus quand il est monte (apres la sortie de
  // l'ancienne, AnimatePresence "wait") : clavier et lecteur d'ecran suivent la question.
  const focusTitle = useCallback((el: HTMLHeadingElement | null) => {
    if (el && navigated.current) el.focus();
  }, []);

  function go(next: number) {
    navigated.current = true;
    setDirection(next > step ? 1 : -1);
    setStep(next);
  }

  async function send(values: z.output<typeof experienceFormSchema>) {
    const sent = await submit(values, siteWeb);
    if (sent) {
      onSent({
        kind: 'experience',
        prenom: values.prenom,
        note: values.noteGlobale,
        fonctions: values.fonctionsTestees,
      });
    }
  }

  // Un champ d'une etape deja passee est refuse : on y revient pour montrer le message.
  function onInvalid(errors: FieldErrors<ExperienceFormValues>) {
    const target = firstStepWithError(errors);
    if (target >= 0 && target !== step) go(target);
  }

  // Entree valide l'etape (sauf dans une zone de texte, ou elle fait un retour a la ligne).
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (step < LAST) {
      e.preventDefault();
      if (ok) go(step + 1);
      return;
    }
    void form.handleSubmit(send, onInvalid)(e);
  }

  const progressLabel = t('progress', { current: step + 1, total: EXPERIENCE_STEPS.length });
  const slide = reduce ? 0 : 28 * direction;

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <BetaHoneypot value={siteWeb} onChange={setSiteWeb} />

        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold text-zinc-500 dark:text-zinc-400">
            {progressLabel}
          </p>
          <Progress
            value={((step + 1) / EXPERIENCE_STEPS.length) * 100}
            aria-label={progressLabel}
            className="h-1.5 bg-zinc-200 dark:bg-zinc-800 [&>div]:bg-zinc-900 dark:[&>div]:bg-zinc-50"
          />
          <p className="sr-only" aria-live="polite">
            {progressLabel}
          </p>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={key}
            initial={{ opacity: 0, x: slide }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -slide }}
            transition={{ duration: reduce ? 0.1 : 0.22, ease: 'easeOut' }}
            className="flex flex-col gap-5"
          >
            <div className="flex flex-col gap-1.5">
              <h2
                id={STEP_TITLE_ID}
                ref={focusTitle}
                tabIndex={-1}
                className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-zinc-950 outline-none sm:text-2xl dark:text-zinc-50"
              >
                {t(`steps.${key}.title`)}
              </h2>
              <p className="text-[15px] leading-[1.5] text-zinc-500 dark:text-zinc-400">
                {t(`steps.${key}.hint`)}
              </p>
            </div>
            <ExperienceStepBody step={key} />
          </motion.div>
        </AnimatePresence>

        {formError && (
          <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => go(step - 1)}
            disabled={step === 0 || sending}
            className={`${BTN} text-zinc-600 dark:text-zinc-400 ${step === 0 ? 'invisible' : ''}`}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
            {t('back')}
          </Button>
          <Button
            type="submit"
            disabled={!ok || sending}
            className={`${BTN} min-w-0 whitespace-normal bg-zinc-900 px-4 text-zinc-50 hover:bg-zinc-800 sm:px-6 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200`}
          >
            {step < LAST ? (
              <>
                {t('next')}
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
              </>
            ) : sending ? (
              <>
                <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="animate-spin" />
                {t('submitting')}
              </>
            ) : (
              <>
                {t('submit')}
                <HugeiconsIcon icon={SentIcon} strokeWidth={1.5} />
              </>
            )}
          </Button>
        </div>
      </form>
    </Form>
  );
}

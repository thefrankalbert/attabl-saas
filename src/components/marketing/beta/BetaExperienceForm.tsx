'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion, useReducedMotion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Loading03Icon,
  SentIcon,
} from '@hugeicons/core-free-icons';
import { useLocale, useTranslations } from 'next-intl';
import type { z } from 'zod';
import { PLAN_AMOUNTS } from '@/lib/billing/pricing';
import {
  experienceFormSchema,
  type ExperienceFormValues,
} from '@/lib/validations/beta-feedback.schema';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Progress, ProgressLabel } from '@/components/shared/progress';
import { BetaHoneypot } from './BetaHoneypot';
import { ExperienceStepBody, stepTitleId } from './BetaExperienceSteps';
import {
  BETA_CARD,
  EXPERIENCE_STEPS,
  canContinue,
  firstStepWithError,
  type BetaRecap,
} from './beta-config';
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

const BTN =
  'h-auto min-h-[44px] rounded-[10px] px-6 py-2 text-[15px] font-semibold max-sm:px-3 max-[359px]:[&_svg]:hidden [&_svg]:size-4';

/** Parcours "Mon experience" : une question par ecran, progression en haut. */
export function BetaExperienceForm({ onSent }: { onSent: (recap: BetaRecap) => void }) {
  const t = useTranslations('betaFeedback');
  // Prix de l'ecran "prix", lu dans le catalogue (jamais en dur dans les textes).
  const prix = new Intl.NumberFormat(useLocale()).format(PLAN_AMOUNTS.starter.monthly);
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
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

  // Le titre de la nouvelle etape prend le focus : clavier et lecteur d'ecran suivent la
  // question. Pas a l'ouverture de la page (navigated faux).
  useEffect(() => {
    if (navigated.current) document.getElementById(stepTitleId(EXPERIENCE_STEPS[step]))?.focus();
  }, [step]);

  function go(next: number) {
    navigated.current = true;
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

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} noValidate>
        <BetaHoneypot value={siteWeb} onChange={setSiteWeb} />
        <p className="sr-only" aria-live="polite">
          {progressLabel}
        </p>
        {/*
          Une carte par etape, toutes montees et empilees dans la meme case de grille,
          alignees en haut. La carte visible epouse son contenu (le bouton reste juste
          sous la question) ; les cartes cachees, invisibles et inertes, reservent la
          hauteur de la plus haute etape dessous : rien ne saute plus bas sur la page.
        */}
        <div className="grid items-start">
          {EXPERIENCE_STEPS.map((s, i) => {
            const active = i === step;
            const label = t('progress', { current: i + 1, total: EXPERIENCE_STEPS.length });
            return (
              <motion.div
                key={s}
                initial={false}
                animate={{ opacity: active ? 1 : 0 }}
                transition={{ duration: reduce ? 0 : 0.2, ease: 'easeOut' }}
                className={`${BETA_CARD} col-start-1 row-start-1 flex flex-col gap-3 sm:gap-4 ${active ? '' : 'pointer-events-none invisible'}`}
                aria-hidden={!active}
                inert={!active}
              >
                <Progress
                  value={((i + 1) / EXPERIENCE_STEPS.length) * 100}
                  className="flex-nowrap items-center [&_[data-slot=progress-track]]:h-1.5 [&_[data-slot=progress-track]]:bg-zinc-200 dark:[&_[data-slot=progress-track]]:bg-zinc-800 [&_[data-slot=progress-indicator]]:bg-zinc-900 dark:[&_[data-slot=progress-indicator]]:bg-zinc-50"
                >
                  <ProgressLabel className="shrink-0 text-[13px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {label}
                  </ProgressLabel>
                </Progress>

                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <h2
                      id={stepTitleId(s)}
                      tabIndex={-1}
                      className="text-lg font-semibold leading-tight tracking-[-0.02em] text-zinc-950 outline-none sm:text-xl dark:text-zinc-50"
                    >
                      {t(`steps.${s}.title`, { prix })}
                    </h2>
                    <p className="text-[13px] leading-[1.4] text-zinc-500 sm:text-sm dark:text-zinc-400">
                      {t(`steps.${s}.hint`)}
                    </p>
                  </div>
                  <ExperienceStepBody step={s} />
                </div>

                {active && formError && (
                  <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                    {formError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => go(i - 1)}
                    disabled={i === 0 || sending}
                    className={`${BTN} text-zinc-600 dark:text-zinc-400 ${i === 0 ? 'invisible' : ''}`}
                  >
                    <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
                    {t('back')}
                  </Button>
                  {/* Seul le bouton de l'etape visible est un bouton d'envoi : la touche
                      Entree vise toujours l'etape en cours. */}
                  <Button
                    type={active ? 'submit' : 'button'}
                    disabled={!active || !ok || sending}
                    className={`${BTN} bg-zinc-900 text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200`}
                  >
                    {i < LAST ? (
                      <>
                        {t('next')}
                        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
                      </>
                    ) : sending ? (
                      <>
                        <HugeiconsIcon
                          icon={Loading03Icon}
                          strokeWidth={1.5}
                          className="animate-spin"
                        />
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
              </motion.div>
            );
          })}
        </div>
      </form>
    </Form>
  );
}

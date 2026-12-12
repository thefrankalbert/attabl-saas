'use client';

import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { BookOpen01Icon, Tick02Icon, WhatsappIcon, Wrench01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { BetaIconTile } from './BetaIconTile';
import { NOTE_ICONS, type BetaRecap, BETA_CARD } from './beta-config';

const NEXT_STEPS: { key: 'read' | 'build' | 'tell'; icon: IconSvgElement }[] = [
  { key: 'read', icon: BookOpen01Icon },
  { key: 'build', icon: Wrench01Icon },
  { key: 'tell', icon: WhatsappIcon },
];

interface BetaFeedbackThanksProps {
  recap: BetaRecap;
  /** Bascule vers l'autre onglet, formulaire vide. */
  onOther: () => void;
  /** Recommence un retour de la meme sorte, formulaire vide. */
  onAnother: () => void;
}

/** Remerciement : la personne revoit ce qu'elle a dit et ce qu'on en fait. */
export function BetaFeedbackThanks({ recap, onOther, onAnother }: BetaFeedbackThanksProps) {
  const t = useTranslations('betaFeedback');
  const reduce = useReducedMotion();
  const isExperience = recap.kind === 'experience';
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Le formulaire (et son bouton) disparait : le focus passe au titre du remerciement.
  useEffect(() => titleRef.current?.focus(), []);
  const appear = (delay: number) =>
    reduce
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.1 } }
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.4, delay, ease: 'easeOut' as const },
        };

  return (
    <div className={`${BETA_CARD} flex flex-col gap-3 sm:gap-4`}>
      <motion.div {...appear(0)} className="flex flex-col items-center gap-2 text-center">
        <motion.div
          initial={reduce ? false : { scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18 }}
          className="flex size-11 items-center justify-center rounded-full bg-zinc-900 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-900"
        >
          <HugeiconsIcon icon={Tick02Icon} size={22} strokeWidth={2} />
        </motion.div>
        <div className="flex flex-col gap-1">
          <h2
            ref={titleRef}
            tabIndex={-1}
            className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 outline-none sm:text-2xl dark:text-zinc-50"
          >
            {t('thanks.title', { name: recap.prenom })}
          </h2>
          <p className="mx-auto max-w-[400px] text-[15px] leading-[1.5] text-zinc-600 dark:text-zinc-400">
            {t('thanks.text')}
          </p>
        </div>
      </motion.div>

      <motion.div
        {...appear(0.12)}
        className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <BetaIconTile
          icon={recap.kind === 'experience' ? NOTE_ICONS[recap.note - 1] : BookOpen01Icon}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs font-semibold uppercase tracking-[0.02em] text-zinc-500 dark:text-zinc-400">
            {t('thanks.recapTitle')}
          </p>
          {recap.kind === 'experience' ? (
            <>
              <p className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
                {t('thanks.recapNote', { note: recap.note, word: t(`notes.${recap.note}`) })}
              </p>
              {recap.fonctions.length > 0 && (
                <p className="break-words text-sm text-zinc-600 dark:text-zinc-400">
                  {t('thanks.recapFunctions', {
                    list: recap.fonctions.map((f) => t(`functions.${f}`)).join(', '),
                  })}
                </p>
              )}
            </>
          ) : (
            <p className="break-words text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
              {t('thanks.recapIdea', { title: recap.titre })}
            </p>
          )}
        </div>
      </motion.div>

      <motion.div {...appear(0.24)} className="flex flex-col gap-2">
        <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
          {t('thanks.nextTitle')}
        </h3>
        <ol className="flex flex-col gap-2">
          {NEXT_STEPS.map((s) => (
            <li key={s.key} className="flex items-center gap-3">
              <BetaIconTile icon={s.icon} />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  {t(`thanks.next.${s.key}.title`)}
                </span>
                <span className="hidden text-sm leading-snug text-zinc-500 sm:block dark:text-zinc-400">
                  {t(`thanks.next.${s.key}.text`)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      </motion.div>

      <motion.div {...appear(0.36)} className="flex flex-col gap-2.5 sm:flex-row">
        <Button
          type="button"
          onClick={onOther}
          className="h-auto min-h-[44px] flex-1 rounded-[10px] max-sm:flex-none bg-zinc-900 px-6 py-2 text-[15px] font-semibold text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {isExperience ? t('thanks.proposeIdea') : t('thanks.tellExperience')}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onAnother}
          className="h-auto min-h-[44px] flex-1 rounded-[10px] max-sm:flex-none border-zinc-200 px-6 py-2 text-[15px] font-semibold dark:border-zinc-800"
        >
          {t('thanks.another')}
        </Button>
      </motion.div>
    </div>
  );
}
